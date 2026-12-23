//! 城市搜索：优先使用内置的全国省市区县坐标库（离线、瞬时），
//! 当本地结果不足时再调用 Open-Meteo 地理编码补全全球城市。

use serde::Serialize;
use serde_json::Value;
use std::sync::LazyLock;
use std::time::Duration;

/// 每项：[名称, 所属地区, 纬度(WGS84), 经度(WGS84), 级别(0=城市/省级, 1=区县)]
static RAW: &str = include_str!("../data/places.json");
static PLACES: LazyLock<Vec<(String, String, f64, f64, i64)>> =
    LazyLock::new(|| serde_json::from_str(RAW).unwrap_or_default());

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PlaceHit {
    pub name: String,
    pub admin: String,
    pub country: String,
    pub lat: f64,
    pub lon: f64,
    /// "cn" = 内置中国城市库；"world" = Open-Meteo 全球地名
    pub source: String,
}

/// 常见海外城市中文名 → Open-Meteo 可稳定检索的英文名。
/// Open-Meteo 对中文查询的海外覆盖不稳定（例如“东京”只命中江苏/浙江的同名村镇），
/// 因此对中文查询追加一次英文别名检索，结果会以中文语言包回显。
const ALIASES: &[(&str, &str)] = &[
    ("东京", "Tokyo"), ("东京都", "Tokyo"), ("大阪", "Osaka"), ("京都", "Kyoto"), ("名古屋", "Nagoya"),
    ("札幌", "Sapporo"), ("福冈", "Fukuoka"), ("冲绳", "Okinawa"), ("那霸", "Naha"),
    ("首尔", "Seoul"), ("釜山", "Busan"), ("济州", "Jeju"),
    ("纽约", "New York"), ("洛杉矶", "Los Angeles"), ("旧金山", "San Francisco"), ("硅谷", "San Jose"),
    ("西雅图", "Seattle"), ("芝加哥", "Chicago"), ("波士顿", "Boston"), ("华盛顿", "Washington"),
    ("迈阿密", "Miami"), ("拉斯维加斯", "Las Vegas"), ("夏威夷", "Honolulu"), ("檀香山", "Honolulu"),
    ("温哥华", "Vancouver"), ("多伦多", "Toronto"), ("蒙特利尔", "Montreal"), ("渥太华", "Ottawa"),
    ("伦敦", "London"), ("曼彻斯特", "Manchester"), ("爱丁堡", "Edinburgh"),
    ("巴黎", "Paris"), ("马赛", "Marseille"), ("尼斯", "Nice"), ("里昂", "Lyon"),
    ("柏林", "Berlin"), ("慕尼黑", "Munich"), ("法兰克福", "Frankfurt"), ("汉堡", "Hamburg"),
    ("罗马", "Rome"), ("米兰", "Milan"), ("威尼斯", "Venice"), ("佛罗伦萨", "Florence"),
    ("马德里", "Madrid"), ("巴塞罗那", "Barcelona"), ("里斯本", "Lisbon"),
    ("阿姆斯特丹", "Amsterdam"), ("布鲁塞尔", "Brussels"), ("苏黎世", "Zurich"), ("日内瓦", "Geneva"),
    ("维也纳", "Vienna"), ("布拉格", "Prague"), ("布达佩斯", "Budapest"), ("华沙", "Warsaw"),
    ("斯德哥尔摩", "Stockholm"), ("奥斯陆", "Oslo"), ("哥本哈根", "Copenhagen"), ("赫尔辛基", "Helsinki"),
    ("都柏林", "Dublin"), ("莫斯科", "Moscow"), ("圣彼得堡", "Saint Petersburg"), ("伊斯坦布尔", "Istanbul"),
    ("迪拜", "Dubai"), ("多哈", "Doha"), ("利雅得", "Riyadh"), ("特拉维夫", "Tel Aviv"),
    ("开罗", "Cairo"), ("开普敦", "Cape Town"), ("约翰内斯堡", "Johannesburg"), ("内罗毕", "Nairobi"),
    ("新加坡", "Singapore"), ("曼谷", "Bangkok"), ("清迈", "Chiang Mai"), ("普吉", "Phuket"),
    ("吉隆坡", "Kuala Lumpur"), ("雅加达", "Jakarta"), ("巴厘岛", "Bali"), ("马尼拉", "Manila"),
    ("河内", "Hanoi"), ("胡志明市", "Ho Chi Minh"), ("金边", "Phnom Penh"), ("仰光", "Yangon"),
    ("新德里", "New Delhi"), ("孟买", "Mumbai"), ("加尔各答", "Kolkata"), ("加德满都", "Kathmandu"),
    ("马尔代夫", "Male"), ("科伦坡", "Colombo"),
    ("悉尼", "Sydney"), ("墨尔本", "Melbourne"), ("布里斯班", "Brisbane"), ("珀斯", "Perth"),
    ("奥克兰", "Auckland"), ("惠灵顿", "Wellington"), ("基督城", "Christchurch"),
    ("圣保罗", "Sao Paulo"), ("里约热内卢", "Rio de Janeiro"), ("布宜诺斯艾利斯", "Buenos Aires"),
    ("圣地亚哥", "Santiago"), ("利马", "Lima"), ("波哥大", "Bogota"), ("墨西哥城", "Mexico City"),
    ("坎昆", "Cancun"),
];

fn alias_for(q: &str) -> Option<&'static str> {
    let key = q.trim().trim_end_matches('市');
    ALIASES
        .iter()
        .find(|(k, _)| *k == q.trim() || *k == key)
        .map(|(_, v)| *v)
}

fn pct_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 3);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

pub fn search_local(query: &str, limit: usize) -> Vec<PlaceHit> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Vec::new();
    }
    let q_chars = q.chars().count() as i32;
    let mut scored: Vec<(i32, i64, usize)> = Vec::new();
    for (i, p) in PLACES.iter().enumerate() {
        let (name, admin, _, _, level) = p;
        let lname = name.to_lowercase();
        let ladmin = admin.to_lowercase();
        let name_score = if lname == q {
            140
        } else if lname.starts_with(&q) {
            120 - (lname.chars().count() as i32 - q_chars).max(0) * 3
        } else if lname.contains(&q) {
            85 - (lname.chars().count() as i32 - q_chars).max(0) * 2
        } else {
            -1
        };
        let admin_score = if name_score < 0 && !ladmin.is_empty() && ladmin.contains(&q) {
            60
        } else {
            -1
        };
        let mut score = name_score.max(admin_score);
        if score > 0 {
            if *level == 0 {
                score += 8;
            }
            scored.push((score, *level, i));
        }
    }
    scored.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    scored
        .into_iter()
        .take(limit)
        .map(|(_, _, i)| {
            let p = &PLACES[i];
            PlaceHit {
                name: p.0.clone(),
                admin: p.1.clone(),
                country: "中国".to_string(),
                lat: p.2,
                lon: p.3,
                source: "cn".to_string(),
            }
        })
        .collect()
}

async fn search_remote(query: &str) -> Result<Vec<PlaceHit>, String> {
    let url = format!(
        "https://geocoding-api.open-meteo.com/v1/search?name={}&count=8&language=zh&format=json",
        pct_encode(query)
    );
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| e.to_string())?;
    let v: Value = client
        .get(&url)
        .header("User-Agent", "LumenWeather/1.0")
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    if let Some(arr) = v.get("results").and_then(|x| x.as_array()) {
        for r in arr {
            let name = r.get("name").and_then(|x| x.as_str()).unwrap_or("").to_string();
            if name.is_empty() {
                continue;
            }
            let country = r.get("country").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let admin1 = r.get("admin1").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let admin2 = r.get("admin2").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let mut parts: Vec<String> = Vec::new();
            if !admin1.is_empty() && admin1 != name {
                parts.push(admin1.clone());
            }
            if !admin2.is_empty() && admin2 != name && admin2 != admin1 {
                parts.push(admin2);
            }
            if !country.is_empty() && country != "中国" {
                parts.push(country.clone());
            }
            let lat = r.get("latitude").and_then(|x| x.as_f64()).unwrap_or(0.0);
            let lon = r.get("longitude").and_then(|x| x.as_f64()).unwrap_or(0.0);
            out.push(PlaceHit {
                name,
                admin: parts.join(" · "),
                country,
                lat,
                lon,
                source: "world".to_string(),
            });
        }
    }
    Ok(out)
}

#[tauri::command]
pub async fn search_places(q: String) -> Vec<PlaceHit> {
    let query = q.trim().to_string();
    if query.is_empty() {
        return Vec::new();
    }
    let mut out = search_local(&query, 10);
    if out.len() < 4 {
        let mut queries: Vec<String> = vec![query.clone()];
        if let Some(en) = alias_for(&query) {
            if !en.eq_ignore_ascii_case(&query) {
                queries.push(en.to_string());
            }
        }
        let local_count = out.len();
        'outer: for qq in &queries {
            if let Ok(remote) = search_remote(qq).await {
                for r in remote {
                    if out.len() >= 12 {
                        break 'outer;
                    }
                    let dup = out.iter().any(|x| {
                        x.name == r.name && (x.lat - r.lat).abs() < 0.25 && (x.lon - r.lon).abs() < 0.25
                    });
                    if !dup {
                        out.push(r);
                    }
                }
            }
            // 原始查询已经命中本地并不多的结果时不必再查别名；否则继续用英文别名补全
            if local_count == 0 && out.len() >= 4 {
                break;
            }
        }
    }
    out
}

fn haversine_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let r = 6371.0_f64;
    let p1 = lat1.to_radians();
    let p2 = lat2.to_radians();
    let dp = (lat2 - lat1).to_radians();
    let dl = (lon2 - lon1).to_radians();
    let a = (dp / 2.0).sin().powi(2) + p1.cos() * p2.cos() * (dl / 2.0).sin().powi(2);
    2.0 * r * a.sqrt().min(1.0).asin()
}

fn coord_label(lat: f64, lon: f64) -> String {
    format!(
        "{:.2}°{}, {:.2}°{}",
        lat.abs(),
        if lat >= 0.0 { "N" } else { "S" },
        lon.abs(),
        if lon >= 0.0 { "E" } else { "W" }
    )
}

async fn reverse_remote(lat: f64, lon: f64) -> Result<PlaceHit, String> {
    let url = format!(
        "https://api.bigdatacloud.net/data/reverse-geocode-client?latitude={}&longitude={}&localityLanguage=zh",
        lat, lon
    );
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| e.to_string())?;
    let v: Value = client
        .get(&url)
        .header("User-Agent", "LumenWeather/1.0")
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    let pick = |k: &str| -> String {
        v.get(k)
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .trim()
            .to_string()
    };
    let city = pick("city");
    let locality = pick("locality");
    let subdiv = pick("principalSubdivision");
    let country = pick("countryName");
    let name = if !city.is_empty() {
        city
    } else if !locality.is_empty() {
        locality
    } else if !subdiv.is_empty() {
        subdiv.clone()
    } else if !country.is_empty() {
        country.clone()
    } else {
        coord_label(lat, lon)
    };
    let mut parts: Vec<String> = Vec::new();
    if !subdiv.is_empty() && subdiv != name {
        parts.push(subdiv);
    }
    if !country.is_empty() && country != "中华人民共和国" && country != name && !parts.contains(&country) {
        parts.push(country.clone());
    }
    Ok(PlaceHit {
        name,
        admin: parts.join(" · "),
        country,
        lat,
        lon,
        source: "map".to_string(),
    })
}

/// 地图落点反查地名：中国境内取距离最近的城市；海外用 BigDataCloud 反向地理编码。
#[tauri::command]
pub async fn locate_point(lat: f64, lon: f64) -> PlaceHit {
    // 境内（含港澳台）：在“城市级”条目里找最近的一个
    let mut best: Option<(f64, &(String, String, f64, f64, i64))> = None;
    for p in PLACES.iter() {
        if p.4 != 0 || p.1.is_empty() {
            continue;
        }
        let d = haversine_km(lat, lon, p.2, p.3);
        if best.map_or(true, |(bd, _)| d < bd) {
            best = Some((d, p));
        }
    }
    if let Some((d, p)) = best {
        if d <= 420.0 {
            return PlaceHit {
                name: p.0.clone(),
                admin: p.1.clone(),
                country: "中国".to_string(),
                lat,
                lon,
                source: "map".to_string(),
            };
        }
    }
    if let Ok(hit) = reverse_remote(lat, lon).await {
        return hit;
    }
    PlaceHit {
        name: coord_label(lat, lon),
        admin: "地图选点".to_string(),
        country: String::new(),
        lat,
        lon,
        source: "map".to_string(),
    }
}