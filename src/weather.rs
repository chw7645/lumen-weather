//! MSN 天气（中国天气网数据）抓取与解析。
//!
//! 数据来源：`https://www.msn.cn/zh-cn/weather/forecast/...`
//! 页面由服务端渲染，完整的天气数据内嵌在 `<script id="redux-data" type="application/json">`
//! 的 `WeatherData._@STATE@_` 节点中。我们按经纬度请求，再把它整理成前端使用的精简结构。

use serde::Serialize;
use serde_json::{json, Value};
use std::time::Duration;

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REDUX_MARKER: &str = "<script id=\"redux-data\" type=\"application/json\">";

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Loc {
    pub display: String,
    pub name: String,
    pub admin: String,
    pub country: String,
    pub lat: f64,
    pub lon: f64,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Now {
    pub temp: f64,
    pub feels: f64,
    pub cap: String,
    pub symbol: String,
    pub is_night: bool,
    pub high: Option<f64>,
    pub low: Option<f64>,
    pub humidity: Option<f64>,
    pub wind_dir: String,
    pub wind_deg: Option<f64>,
    pub wind_level: String,
    pub wind_speed: Option<f64>,
    pub wind_gust: Option<f64>,
    pub pressure: Option<f64>,
    pub visibility: Option<f64>,
    pub uv: Option<f64>,
    pub uv_desc: String,
    pub dew_point: Option<f64>,
    pub cloud_cover: Option<f64>,
    pub precip_chance: Option<f64>,
    pub aqi: Option<f64>,
    pub aqi_severity: String,
    pub primary_pollutant: String,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Hour {
    pub time: String,
    pub temp: f64,
    pub feels: Option<f64>,
    pub symbol: String,
    pub cap: String,
    pub is_night: bool,
    pub pop: Option<f64>,
    pub wind_dir: String,
    pub wind_deg: Option<f64>,
    pub wind_speed: Option<f64>,
    pub wind_gust: Option<f64>,
    pub humidity: Option<f64>,
    pub dew_point: Option<f64>,
    pub pressure: Option<f64>,
    pub visibility: Option<f64>,
    pub uv: Option<f64>,
    pub cloud_cover: Option<f64>,
    pub rain: f64,
    pub snow: f64,
    pub aqi: Option<f64>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Day {
    pub date: String,
    pub symbol: String,
    pub day_symbol: String,
    pub night_symbol: String,
    pub day_cap: String,
    pub night_cap: String,
    pub high: Option<f64>,
    pub low: Option<f64>,
    pub high_feels: Option<f64>,
    pub low_feels: Option<f64>,
    pub pop: Option<f64>,
    pub rain: String,
    pub snow: String,
    pub rain_mm: Option<f64>,
    pub snow_mm: Option<f64>,
    pub wind_max: Option<f64>,
    pub wind_speed: Option<f64>,
    pub wind_deg: Option<f64>,
    pub humidity: Option<f64>,
    pub humidity_low: Option<f64>,
    pub humidity_high: Option<f64>,
    pub visibility: Option<f64>,
    pub dew_point: Option<f64>,
    pub pressure: Option<f64>,
    pub uv: Option<f64>,
    pub uv_desc: String,
    pub aqi: Option<f64>,
    pub sunrise: String,
    pub sunset: String,
    pub moon_phase: String,
    pub day_summary: String,
    pub night_summary: String,
    pub summary: String,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Alert {
    pub title: String,
    pub event: String,
    pub severity: String,
    pub short_cap: String,
    pub credit: String,
    pub start: String,
    pub end: String,
    pub guide: String,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Nowcast {
    pub summary: String,
    pub short_summary: String,
    pub taskbar: String,
    pub minutes_between: f64,
    pub template_type: String,
    pub is_raining: bool,
    pub precipitation: Vec<f64>,
    pub accumulation: Vec<f64>,
    pub has_data: bool,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Life {
    pub label: String,
    pub taskbar: String,
    pub summary: String,
    pub category: Option<f64>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Sun {
    pub sunrise: String,
    pub sunset: String,
    pub moon_phase: String,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Weather {
    pub loc: Loc,
    pub updated: String,
    pub source: String,
    pub source_id: String,
    pub now: Now,
    pub hourly: Vec<Hour>,
    pub daily: Vec<Day>,
    pub alerts: Vec<Alert>,
    pub nowcast: Nowcast,
    pub life: Vec<Life>,
    pub sun: Sun,
}

/* ----------------------------- 工具函数 ----------------------------- */

fn b64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    let mut i = 0;
    while i + 3 <= input.len() {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8) | input[i + 2] as u32;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(TABLE[((n >> 6) & 63) as usize] as char);
        out.push(TABLE[(n & 63) as usize] as char);
        i += 3;
    }
    let rem = input.len() - i;
    if rem == 1 {
        let n = (input[i] as u32) << 16;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push('=');
        out.push('=');
    } else if rem == 2 {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8);
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(TABLE[((n >> 6) & 63) as usize] as char);
        out.push('=');
    }
    out
}

fn pct(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn get<'a>(v: &'a Value, path: &[&str]) -> Option<&'a Value> {
    let mut cur = v;
    for p in path {
        cur = cur.get(*p)?;
    }
    Some(cur)
}

fn s_at(v: &Value, path: &[&str]) -> String {
    match get(v, path) {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn f_at(v: &Value, path: &[&str]) -> Option<f64> {
    match get(v, path)? {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse::<f64>().ok(),
        _ => None,
    }
}

fn pct_at(v: &Value, path: &[&str]) -> Option<f64> {
    let s = match get(v, path)? {
        Value::String(s) => s.trim().trim_end_matches('%').to_string(),
        Value::Number(n) => n.to_string(),
        _ => return None,
    };
    s.parse::<f64>().ok()
}

/// 从 "18 公里/小时"、"4°"、"1027 hPa" 这类带单位的字符串里取出前导数字。
fn lead_num(s: &str) -> Option<f64> {
    let t = s.trim();
    if t.is_empty() || t.eq_ignore_ascii_case("N/A") || t.eq_ignore_ascii_case("undefined") {
        return None;
    }
    let mut end = 0usize;
    let mut seen_dot = false;
    for (i, ch) in t.char_indices() {
        if ch.is_ascii_digit() {
            end = i + ch.len_utf8();
        } else if ch == '.' && !seen_dot {
            seen_dot = true;
        } else if i == 0 && (ch == '-' || ch == '+') {
            end = i + ch.len_utf8();
        } else {
            break;
        }
    }
    if end == 0 {
        return None;
    }
    t[..end].parse::<f64>().ok()
}

fn num_or_lead(v: &Value, path: &[&str]) -> Option<f64> {
    f_at(v, path).or_else(|| {
        let s = s_at(v, path);
        lead_num(&s)
    })
}

fn arr_at(v: &Value, path: &[&str]) -> Vec<f64> {
    get(v, path)
        .and_then(|x| x.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
                .collect()
        })
        .unwrap_or_default()
}

fn iso_date(s: &str) -> String {
    if s.len() >= 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-' {
        s[..10].to_string()
    } else {
        String::new()
    }
}

/// 只保留 "HH:MM"，兼容带时区的 ISO 字符串或已经是 HH:MM 的片段。
fn hhmm(s: &str) -> String {
    if s.len() >= 16 && s.as_bytes()[13] == b':' {
        s[11..16].to_string()
    } else if s.len() >= 5 && s.as_bytes()[2] == b':' {
        s[..5].to_string()
    } else {
        s.to_string()
    }
}

/// 把 `type.subType` 映射为中文栏目名（MSN 生活指数类型编号）。
fn life_label(t: i64, st: i64) -> String {
    let label = match (t, st) {
        (1, 1) => "穿衣",
        (1, 2) => "感冒",
        (1, 3) => "体感舒适度",
        (1, 4) => "中暑风险",
        (1, 5) => "防晒",
        (2, 10) | (2, 11) => "雨伞",
        (2, 12) => "晾晒",
        (2, 13) => "洗车",
        (3, 26) => "出行",
        (3, 20) => "运动",
        (3, 21) => "晨练",
        (3, 22) => "钓鱼",
        _ => "",
    };
    if label.is_empty() {
        format!("生活指数 {}.{}", t, st)
    } else {
        label.to_string()
    }
}

/* ----------------------------- 解析逻辑 ----------------------------- */

fn parse_state(html: &str) -> Result<Value, String> {
    let start = html
        .find(REDUX_MARKER)
        .ok_or_else(|| "未能从 MSN 页面中找到天气数据（页面结构可能已变化）".to_string())?
        + REDUX_MARKER.len();
    let rest = &html[start..];
    let end = rest
        .find("</script>")
        .ok_or_else(|| "天气数据块不完整，请稍后重试".to_string())?;
    serde_json::from_str::<Value>(&rest[..end])
        .map_err(|e| format!("天气数据解析失败：{}", e))
}

fn parse_weather(state: &Value, lat: f64, lon: f64, label: &str, admin: &str) -> Result<Weather, String> {
    let w = state
        .get("WeatherData")
        .and_then(|x| x.get("_@STATE@_"))
        .ok_or_else(|| "MSN 返回的数据中没有天气节点".to_string())?;

    let cc = w.get("currentCondition").cloned().unwrap_or(Value::Null);
    let raw = cc.get("currentRaw").cloned().unwrap_or(Value::Null);
    let loc_raw = cc.get("locationRaw").cloned().unwrap_or(Value::Null);
    let forecast = w
        .get("forecast")
        .and_then(|x| x.as_array())
        .cloned()
        .unwrap_or_default();

    // ---- 位置名称：优先使用调用方提供的搜索名 / 反向地理编码名 ----
    let msn_display = s_at(&loc_raw, &["displayName"]);
    let name = if !label.is_empty() {
        label.to_string()
    } else if !s_at(&loc_raw, &["locality"]).is_empty() {
        s_at(&loc_raw, &["locality"])
    } else if !msn_display.is_empty() {
        msn_display.clone()
    } else {
        format!("{:.2}°, {:.2}°", lat, lon)
    };
    let admin_final = if !admin.is_empty() {
        admin.to_string()
    } else if !label.is_empty() {
        String::new()
    } else {
        let parts: Vec<String> = [
            s_at(&loc_raw, &["subRegion"]),
            s_at(&loc_raw, &["region"]),
        ]
        .into_iter()
        .filter(|p| !p.is_empty() && p != &name)
        .collect();
        parts.join(" · ")
    };
    let country = s_at(&loc_raw, &["country"]);
    let display = if admin_final.is_empty() {
        name.clone()
    } else {
        format!("{} · {}", admin_final, name)
    };

    // ---- 当前天气 ----
    let d0 = forecast.first().cloned().unwrap_or(Value::Null);
    let curr_temp = f_at(&raw, &["temp"])
        .or_else(|| f_at(&cc, &["currentTemperature"]))
        .unwrap_or(0.0);
    let now = Now {
        temp: curr_temp,
        feels: f_at(&raw, &["feels"]).unwrap_or(curr_temp),
        cap: {
            let c = s_at(&raw, &["cap"]);
            if c.is_empty() { s_at(&cc, &["shortCap"]) } else { c }
        },
        symbol: s_at(&raw, &["symbol"]),
        is_night: raw.get("daytime").and_then(|x| x.as_str()) == Some("n"),
        high: f_at(&d0, &["highTemp"]),
        low: f_at(&d0, &["lowTemp"]),
        humidity: f_at(&raw, &["rh"]).or_else(|| pct_at(&cc, &["humidity"])),
        wind_dir: {
            let d = s_at(&raw, &["pvdrWindDir"]);
            if d.is_empty() {
                s_at(&raw, &["windDesc"]).split_whitespace().next().unwrap_or("").to_string()
            } else {
                d
            }
        },
        wind_deg: f_at(&raw, &["windDir"]),
        wind_level: s_at(&raw, &["pvdrWindSpd"]),
        wind_speed: f_at(&raw, &["windSpd"]).or_else(|| f_at(&cc, &["windSpeedNumber"])),
        wind_gust: f_at(&raw, &["windGust"]),
        pressure: f_at(&raw, &["baro"]),
        visibility: f_at(&raw, &["vis"]),
        uv: f_at(&raw, &["uv"]).or_else(|| f_at(&cc, &["uv"])),
        uv_desc: {
            let d = s_at(&raw, &["uvDesc"]);
            if d.is_empty() { s_at(&cc, &["uvDesc"]) } else { d }
        },
        dew_point: f_at(&raw, &["dewPt"]),
        cloud_cover: f_at(&raw, &["cloudCover"]),
        precip_chance: pct_at(&cc, &["precipitation", "children"]),
        aqi: f_at(&raw, &["aqi"]).or_else(|| f_at(&cc, &["aqi"])),
        aqi_severity: {
            let d = s_at(&raw, &["aqiSeverity"]);
            if d.is_empty() { s_at(&cc, &["aqiSeverity"]) } else { d }
        },
        primary_pollutant: {
            let d = s_at(&raw, &["primaryPollutant"]);
            if d.is_empty() { s_at(&cc, &["primaryPollutant"]) } else { d }
        },
    };

    // ---- 逐时（今天剩余时段 + 明天全天，取前 24 条）----
    let mut hourly: Vec<Hour> = Vec::new();
    for day in forecast.iter().take(2) {
        if let Some(hs) = day.get("hourly").and_then(|x| x.as_array()) {
            for h in hs {
                let time = s_at(h, &["timeStr"]);
                if time.is_empty() && hourly.len() >= 24 {
                    break;
                }
                hourly.push(Hour {
                    time,
                    temp: f_at(h, &["temperature"]).unwrap_or(0.0),
                    feels: f_at(h, &["feels"]),
                    symbol: s_at(h, &["symbol"]),
                    cap: s_at(h, &["cap"]),
                    is_night: h.get("daytime").and_then(|x| x.as_str()) == Some("n"),
                    pop: f_at(h, &["precipitation"]).or_else(|| pct_at(h, &["precipitation"])),
                    wind_dir: s_at(h, &["windDesc"]),
                    wind_deg: f_at(h, &["windDir"]),
                    wind_speed: num_or_lead(h, &["windSpeed"]),
                    wind_gust: num_or_lead(h, &["windGust"]),
                    humidity: pct_at(h, &["humidity"]).or_else(|| f_at(h, &["rh"])),
                    dew_point: num_or_lead(h, &["dewPt"]),
                    pressure: num_or_lead(h, &["airPressure"]),
                    visibility: f_at(h, &["visibility"]).or_else(|| num_or_lead(h, &["vis"])),
                    uv: num_or_lead(h, &["uv"]),
                    cloud_cover: pct_at(h, &["cloudCover"]),
                    rain: f_at(h, &["rainAmount"]).unwrap_or(0.0),
                    snow: f_at(h, &["snowAmount"]).unwrap_or(0.0),
                    aqi: f_at(h, &["aqi"]).filter(|v| *v > 0.0),
                });
                if hourly.len() >= 24 {
                    break;
                }
            }
        }
        if hourly.len() >= 24 {
            break;
        }
    }

    // ---- 10 天预报 ----
    let mut daily: Vec<Day> = Vec::new();
    for d in &forecast {
        let date = {
            let v = iso_date(&s_at(d, &["almanac", "valid"]));
            if v.is_empty() {
                iso_date(&s_at(d, &["validTime", "dataValue"]))
            } else {
                v
            }
        };
        let summary = d
            .get("summaries")
            .and_then(|x| x.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| x.as_str())
                    .map(|x| x.trim())
                    .filter(|x| !x.is_empty())
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .unwrap_or_default();

        // dayNightSummaries 的结构是 { dataType:"Map", dataValue:[["day",[...]],["night",[...]]] }
        let mut day_summary = String::new();
        let mut night_summary = String::new();
        if let Some(pairs) = d
            .get("dayNightSummaries")
            .and_then(|x| x.get("dataValue"))
            .and_then(|x| x.as_array())
        {
            for pair in pairs {
                let key = pair.get(0).and_then(|x| x.as_str()).unwrap_or("");
                let text = pair
                    .get(1)
                    .and_then(|x| x.as_array())
                    .map(|a| {
                        a.iter()
                            .filter_map(|x| x.as_str())
                            .map(|x| x.trim())
                            .filter(|x| !x.is_empty())
                            .collect::<Vec<_>>()
                            .join(" ")
                    })
                    .unwrap_or_default();
                if key == "day" {
                    day_summary = text;
                } else if key == "night" {
                    night_summary = text;
                }
            }
        }

        let rain_mm = num_or_lead(d, &["rainAmount"]);
        let snow_mm = num_or_lead(d, &["snowAmount"]);
        daily.push(Day {
            date,
            symbol: s_at(d, &["symbol"]),
            day_symbol: {
                let v = s_at(d, &["daySymbol"]);
                if v.is_empty() { s_at(d, &["symbol"]) } else { v }
            },
            night_symbol: s_at(d, &["nightSymbol"]),
            day_cap: {
                let v = s_at(d, &["dayCap"]);
                if v.is_empty() { s_at(d, &["cap"]) } else { v }
            },
            night_cap: s_at(d, &["nightCap"]),
            high: f_at(d, &["highTemp"]),
            low: f_at(d, &["lowTemp"]),
            high_feels: f_at(d, &["highFeels"]),
            low_feels: f_at(d, &["lowFeels"]),
            pop: f_at(d, &["precipitation"]).or_else(|| pct_at(d, &["precipitation"])),
            rain: s_at(d, &["rainAmount"]),
            snow: s_at(d, &["snowAmount"]),
            rain_mm,
            snow_mm,
            wind_max: f_at(d, &["windMaxRaw"]).or_else(|| f_at(d, &["windMax"])),
            wind_speed: f_at(d, &["windSpeed"]),
            wind_deg: f_at(d, &["windMaxDir"]),
            humidity: pct_at(d, &["humidity"]),
            humidity_low: pct_at(d, &["humidityLow"]),
            humidity_high: pct_at(d, &["humidityHi"]),
            visibility: f_at(d, &["visibility"]),
            dew_point: num_or_lead(d, &["dewPt"]),
            pressure: num_or_lead(d, &["airPressure"]),
            uv: f_at(d, &["uv"]),
            uv_desc: s_at(d, &["uvDesc"]),
            aqi: f_at(d, &["aqi"]).filter(|v| *v > 0.0),
            sunrise: hhmm(&s_at(d, &["almanac", "sunrise"])),
            sunset: hhmm(&s_at(d, &["almanac", "sunset"])),
            moon_phase: s_at(d, &["almanac", "moonPhase"]),
            day_summary,
            night_summary,
            summary,
        });
    }

    // ---- 预警 ----
    let alerts: Vec<Alert> = w
        .get("alertsInfoList")
        .and_then(|x| x.as_array())
        .map(|a| {
            a.iter()
                .map(|x| Alert {
                    title: s_at(x, &["title"]),
                    event: s_at(x, &["event"]),
                    severity: s_at(x, &["severity"]),
                    short_cap: s_at(x, &["shortCap"]),
                    credit: s_at(x, &["credit"]),
                    start: s_at(x, &["start"]),
                    end: s_at(x, &["end"]),
                    guide: s_at(x, &["safetyGuide"]),
                })
                .collect()
        })
        .unwrap_or_default();

    // ---- 分钟级降水 ----
    let nc = w.get("nowcasting").cloned().unwrap_or(Value::Null);
    let precipitation = arr_at(&nc, &["precipitation"]);
    let accumulation = arr_at(&nc, &["precipitationAccumulation"]);
    let nowcast = Nowcast {
        summary: s_at(&nc, &["summary"]),
        short_summary: s_at(&nc, &["shortSummary"]),
        taskbar: s_at(&nc, &["taskbarSummary"]),
        minutes_between: f_at(&nc, &["minutesBetweenHorrizons"]).unwrap_or(4.0),
        template_type: s_at(&nc, &["templateType"]),
        is_raining: nc.get("isRaining").and_then(|x| x.as_bool()).unwrap_or(false),
        has_data: !precipitation.is_empty(),
        precipitation,
        accumulation,
    };

    // ---- 今日生活指数 ----
    let life: Vec<Life> = w
        .get("lifeActivityData")
        .and_then(|x| x.get("days"))
        .and_then(|x| x.as_array())
        .and_then(|days| days.first())
        .and_then(|d| d.get("lifeDailyIndices"))
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .map(|ix| {
                    let t = f_at(ix, &["type"]).unwrap_or(0.0) as i64;
                    let st = f_at(ix, &["subType"]).unwrap_or(0.0) as i64;
                    let summary = {
                        let sm = s_at(ix, &["summary"]);
                        if sm.is_empty() { s_at(ix, &["shortSummary"]) } else { sm }
                    };
                    Life {
                        label: life_label(t, st),
                        taskbar: s_at(ix, &["taskbarSummary"]),
                        summary,
                        category: f_at(ix, &["category"]),
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    // ---- 日出日落 ----
    let sun = Sun {
        sunrise: daily.first().map(|d| d.sunrise.clone()).unwrap_or_default(),
        sunset: daily.first().map(|d| d.sunset.clone()).unwrap_or_default(),
        moon_phase: daily.first().map(|d| d.moon_phase.clone()).unwrap_or_default(),
    };

    // 界面统一显示「MSN 天气」：MSN 中国站返回的 provider 字段写的是其底层数据供应商，
    // 但对用户而言数据就是从 msn.cn 天气页获取的，不需要露出来。
    let provider = "MSN 天气".to_string();

    Ok(Weather {
        loc: Loc {
            display,
            name,
            admin: admin_final,
            country,
            lat,
            lon,
        },
        updated: s_at(w, &["lastUpdated"]),
        source: provider,
        source_id: s_at(w, &["source", "id"]),
        now,
        hourly,
        daily,
        alerts,
        nowcast,
        life,
        sun,
    })
}

/// 按经纬度抓取 MSN 天气。
pub async fn fetch_weather(
    lat: f64,
    lon: f64,
    label: &str,
    admin: &str,
) -> Result<Weather, String> {
    let loc_json = json!({
        "l": label,
        "r": "",
        "r2": "",
        "c": "中华人民共和国",
        "i": "CN",
        "g": "zh-cn",
        "x": format!("{}", lon),
        "y": format!("{}", lat)
    })
    .to_string();
    let loc_b64 = pct(&b64(loc_json.as_bytes()));
    let url = format!(
        "https://www.msn.cn/zh-cn/weather/forecast/in-loc?loc={}&weadegreetype=C",
        loc_b64
    );

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(22))
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("初始化网络客户端失败：{}", e))?;

    let resp = client
        .get(&url)
        .header("User-Agent", UA)
        .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
        .header("Accept-Language", "zh-CN,zh;q=0.9")
        .send()
        .await
        .map_err(|e| format!("网络请求失败：{}", e))?;

    if !resp.status().is_success() {
        return Err(format!("MSN 天气服务返回异常状态：HTTP {}", resp.status().as_u16()));
    }
    let html = resp.text().await.map_err(|e| format!("读取天气页面失败：{}", e))?;
    let state = parse_state(&html)?;
    parse_weather(&state, lat, lon, label, admin)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn msn_real_payload_new_fields() {
        let w = tauri::async_runtime::block_on(fetch_weather(31.8118, 119.9703, "常州市", "江苏省"))
            .expect("fetch msn weather");
        assert!(!w.hourly.is_empty(), "no hourly");
        assert!(w.daily.len() >= 10, "daily too few: {}", w.daily.len());
        let h = &w.hourly[0];
        assert!(h.feels.is_some(), "hour feels missing");
        assert!(h.wind_gust.is_some(), "hour gust missing");
        assert!(h.pressure.is_some(), "hour pressure missing");
        assert!(h.visibility.is_some(), "hour visibility missing");
        let d = &w.daily[0];
        assert!(d.high_feels.is_some(), "day highFeels missing");
        assert!(d.low_feels.is_some(), "day lowFeels missing");
        assert!(d.rain_mm.is_some() || d.snow_mm.is_some(), "day rain/snow mm missing");
        assert!(d.day_summary.len() > 0 || d.night_summary.len() > 0, "day/night summaries missing");
        assert!(d.day_symbol.len() > 0 && d.night_symbol.len() > 0, "day/night symbols missing");
        assert!(d.pressure.is_some(), "day pressure missing");
        assert!(d.sunrise.len() >= 4 && d.sunset.len() >= 4, "almanac sunrise/sunset missing");
        assert!(!w.sun.sunrise.is_empty() && !w.sun.sunset.is_empty(), "sun missing");
        eprintln!(
            "msn: now={} feels={} pressure={:?} hourly0(feels={:?} gust={:?} pressure={:?} vis={:?} uv={:?} cloud={:?} rain={}) daily0(highFeels={:?} lowFeels={:?} rain={:?} snow={:?} hum={:?} press={:?} vis={:?} uv={:?} dayCap={} nightCap={} daySummary={:?} sunrise={} sunset={} moon={})",
            w.now.temp, w.now.feels, w.now.pressure,
            h.feels, h.wind_gust, h.pressure, h.visibility, h.uv, h.cloud_cover, h.rain,
            d.high_feels, d.low_feels, d.rain_mm, d.snow_mm, d.humidity, d.pressure, d.visibility, d.uv,
            d.day_cap, d.night_cap, d.day_summary, d.sunrise, d.sunset, d.moon_phase
        );
    }
}