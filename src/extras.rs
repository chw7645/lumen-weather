//! Breezy 风格补充数据（MSN 不提供的部分）。
//!
//! - Open-Meteo Air Quality：污染物浓度明细、欧洲/美国 AQI、花粉（目前仅欧洲有花粉值）
//! - Open-Meteo Forecast：11–16 日延伸预报、日照时长、阵风
//! - Open-Meteo Climate：1991–2020 按月常年值（用于逐日趋势参考线）
//! - MET Norway Sunrise/Moon：月出、月落、月相角度
//!
//! 所有函数失败时只返回 Err，由前端静默降级；主天气始终来自 MSN。

use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

const OPEN_UA: &str = "LumenWeather/2.0 (personal weather journal app)";
const MET_UA: &str = "LumenWeather/2.0 local-app";

fn client(secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(secs))
        .connect_timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| format!("初始化网络客户端失败：{e}"))
}

fn vf(v: &Value, key: &str) -> Option<f64> {
    v.get(key).and_then(|x| x.as_f64())
}

/* --------------------------- 空气质量明细 --------------------------- */

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AirNow {
    pub time: String,
    pub pm25: Option<f64>,
    pub pm10: Option<f64>,
    pub o3: Option<f64>,
    pub no2: Option<f64>,
    pub so2: Option<f64>,
    pub co: Option<f64>,
    pub european_aqi: Option<f64>,
    pub us_aqi: Option<f64>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AirHour {
    pub time: String,
    pub eu_aqi: Option<f64>,
    pub pm25: Option<f64>,
    pub pm10: Option<f64>,
    pub o3: Option<f64>,
    pub no2: Option<f64>,
    pub so2: Option<f64>,
    pub co: Option<f64>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct PollenItem {
    pub key: String,
    pub label: String,
    pub value: f64,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AirDetail {
    pub now: AirNow,
    pub hourly: Vec<AirHour>,
    pub pollen: Vec<PollenItem>,
    pub source: String,
}

#[tauri::command]
pub async fn get_air_detail(lat: f64, lon: f64) -> Result<AirDetail, String> {
    let c = client(14)?;
    let url = "https://air-quality-api.open-meteo.com/v1/air-quality";
    let resp = c
        .get(url)
        .header("User-Agent", OPEN_UA)
        .query(&[
            ("latitude", format!("{lat}")),
            ("longitude", format!("{lon}")),
            (
                "current",
                "pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,european_aqi,us_aqi".to_string(),
            ),
            (
                "hourly",
                "european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen".to_string(),
            ),
            ("forecast_days", "2".to_string()),
            ("timezone", "auto".to_string()),
        ])
        .send()
        .await
        .map_err(|e| format!("Open-Meteo 空气质量请求失败：{e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Open-Meteo 空气质量返回 HTTP {}", resp.status().as_u16()));
    }
    let v: Value = resp.json().await.map_err(|e| format!("Open-Meteo 空气质量解析失败：{e}"))?;
    let cur = v.get("current").cloned().unwrap_or(Value::Null);
    let now = AirNow {
        time: cur.get("time").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        pm25: vf(&cur, "pm2_5"),
        pm10: vf(&cur, "pm10"),
        o3: vf(&cur, "ozone"),
        no2: vf(&cur, "nitrogen_dioxide"),
        so2: vf(&cur, "sulphur_dioxide"),
        co: vf(&cur, "carbon_monoxide"),
        european_aqi: vf(&cur, "european_aqi"),
        us_aqi: vf(&cur, "us_aqi"),
    };
    let hourly = v.get("hourly").cloned().unwrap_or(Value::Null);
    let times: Vec<String> = hourly
        .get("time")
        .and_then(|x| x.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
        .unwrap_or_default();
    let arr = |key: &str| -> Vec<Option<f64>> {
        hourly
            .get(key)
            .and_then(|x| x.as_array())
            .map(|a| a.iter().map(|x| x.as_f64()).collect())
            .unwrap_or_default()
    };
    let c_eu = arr("european_aqi");
    let c_pm25 = arr("pm2_5");
    let c_pm10 = arr("pm10");
    let c_o3 = arr("ozone");
    let c_no2 = arr("nitrogen_dioxide");
    let c_so2 = arr("sulphur_dioxide");
    let c_co = arr("carbon_monoxide");
    let get = |a: &Vec<Option<f64>>, i: usize| a.get(i).copied().flatten();
    let mut list = Vec::with_capacity(times.len());
    for (i, t) in times.iter().enumerate() {
        list.push(AirHour {
            time: t.clone(),
            eu_aqi: get(&c_eu, i),
            pm25: get(&c_pm25, i),
            pm10: get(&c_pm10, i),
            o3: get(&c_o3, i),
            no2: get(&c_no2, i),
            so2: get(&c_so2, i),
            co: get(&c_co, i),
        });
    }

    // 花粉：Open-Meteo 目前只有欧洲区域有值；取当前小时及之后 3 小时最大值。
    let cur_hour = if now.time.len() >= 13 { now.time[..13].to_string() } else { String::new() };
    let start = times.iter().position(|t| t.len() >= 13 && t[..13] == cur_hour).unwrap_or(0);
    let end = (start + 4).min(times.len());
    let mut pollen = Vec::new();
    for (key, label) in [
        ("alder_pollen", "桤木"),
        ("birch_pollen", "桦树"),
        ("grass_pollen", "禾本科"),
        ("mugwort_pollen", "蒿属"),
        ("olive_pollen", "橄榄"),
        ("ragweed_pollen", "豚草"),
    ] {
        let a = arr(key);
        let mut maxv: Option<f64> = None;
        for i in start..end {
            if let Some(x) = get(&a, i) {
                if x.is_finite() {
                    maxv = Some(maxv.map(|m| m.max(x)).unwrap_or(x));
                }
            }
        }
        if let Some(value) = maxv {
            pollen.push(PollenItem { key: key.to_string(), label: label.to_string(), value });
        }
    }

    Ok(AirDetail {
        now,
        hourly: list,
        pollen,
        source: "Open-Meteo Air Quality（CAMS 欧洲模式）".to_string(),
    })
}

/* --------------------------- 延伸预报 / 日照 / 月亮 --------------------------- */

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ExtraDay {
    pub date: String,
    pub code: f64,
    pub symbol: String,
    pub high: Option<f64>,
    pub low: Option<f64>,
    pub pop: Option<f64>,
    pub precip: Option<f64>,
    pub wind_max: Option<f64>,
    pub wind_gust: Option<f64>,
    pub wind_deg: Option<f64>,
    pub uv: Option<f64>,
    pub sunshine_min: Option<f64>,
    pub daylight_min: Option<f64>,
    pub sunrise: String,
    pub sunset: String,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct MoonInfo {
    pub date: String,
    pub moonrise: String,
    pub moonset: String,
    pub phase_angle: Option<f64>,
    pub high_moon: String,
    pub source: String,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct MeteoExtra {
    pub days: Vec<ExtraDay>,
    pub moon: Option<MoonInfo>,
    pub source: String,
}

fn wmo_symbol(code: f64) -> &'static str {
    match code as i64 {
        0 => "d000",
        1 => "d100",
        2 => "d200",
        3 => "d400",
        45 | 48 => "fog",
        51 | 53 | 55 | 56 | 57 => "d500",
        61 | 63 | 65 | 66 | 67 | 80 | 81 | 82 => "d500",
        68 | 69 => "d413",
        71 | 73 | 75 | 77 | 85 | 86 => "d412",
        95 | 96 | 99 => "d440",
        _ => "d300",
    }
}

fn hhmm_iso(s: &str) -> String {
    if s.len() >= 16 && s.as_bytes()[13] == b':' {
        s[11..16].to_string()
    } else if s.len() >= 5 && s.as_bytes()[2] == b':' {
        s[..5].to_string()
    } else {
        String::new()
    }
}

async fn fetch_open_meteo_days(lat: f64, lon: f64) -> Result<Vec<ExtraDay>, String> {
    let c = client(13)?;
    let resp = c
        .get("https://api.open-meteo.com/v1/forecast")
        .header("User-Agent", OPEN_UA)
        .query(&[
            ("latitude", format!("{lat}")),
            ("longitude", format!("{lon}")),
            (
                "daily",
                "temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,uv_index_max,sunshine_duration,daylight_duration,sunrise,sunset".to_string(),
            ),
            ("forecast_days", "16".to_string()),
            ("timezone", "auto".to_string()),
        ])
        .send()
        .await
        .map_err(|e| format!("Open-Meteo 延伸预报请求失败：{e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Open-Meteo 延伸预报返回 HTTP {}", resp.status().as_u16()));
    }
    let v: Value = resp.json().await.map_err(|e| format!("Open-Meteo 延伸预报解析失败：{e}"))?;
    let d = v.get("daily").cloned().unwrap_or(Value::Null);
    let dates: Vec<String> = d
        .get("time")
        .and_then(|x| x.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
        .unwrap_or_default();
    let arr = |key: &str| -> Vec<Option<f64>> {
        d.get(key)
            .and_then(|x| x.as_array())
            .map(|a| a.iter().map(|x| x.as_f64()).collect())
            .unwrap_or_default()
    };
    let high = arr("temperature_2m_max");
    let low = arr("temperature_2m_min");
    let code = arr("weather_code");
    let pop = arr("precipitation_probability_max");
    let precip = arr("precipitation_sum");
    let wind = arr("wind_speed_10m_max");
    let gust = arr("wind_gusts_10m_max");
    let wdir = arr("wind_direction_10m_dominant");
    let uv = arr("uv_index_max");
    let sun = arr("sunshine_duration");
    let daylight = arr("daylight_duration");
    let sr: Vec<String> = d
        .get("sunrise")
        .and_then(|x| x.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
        .unwrap_or_default();
    let ss: Vec<String> = d
        .get("sunset")
        .and_then(|x| x.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
        .unwrap_or_default();
    let g = |a: &Vec<Option<f64>>, i: usize| a.get(i).copied().flatten();
    let mut out = Vec::with_capacity(dates.len());
    for (i, date) in dates.iter().enumerate() {
        let c = g(&code, i).unwrap_or(-1.0);
        out.push(ExtraDay {
            date: date.clone(),
            code: c,
            symbol: wmo_symbol(c).to_string(),
            high: g(&high, i),
            low: g(&low, i),
            pop: g(&pop, i),
            precip: g(&precip, i),
            wind_max: g(&wind, i),
            wind_gust: g(&gust, i),
            wind_deg: g(&wdir, i),
            uv: g(&uv, i),
            sunshine_min: g(&sun, i).map(|s| s / 60.0),
            daylight_min: g(&daylight, i).map(|s| s / 60.0),
            sunrise: sr.get(i).map(|s| hhmm_iso(s)).unwrap_or_default(),
            sunset: ss.get(i).map(|s| hhmm_iso(s)).unwrap_or_default(),
        });
    }
    Ok(out)
}

async fn fetch_moon(lat: f64, lon: f64, date: &str, offset: &str) -> Result<MoonInfo, String> {
    let c = client(10)?;
    let resp = c
        .get("https://api.met.no/weatherapi/sunrise/3.0/moon")
        .header("User-Agent", MET_UA)
        .query(&[
            ("lat", format!("{lat}")),
            ("lon", format!("{lon}")),
            ("date", date.to_string()),
            ("offset", offset.to_string()),
        ])
        .send()
        .await
        .map_err(|e| format!("MET Norway 月亮请求失败：{e}"))?;
    if !resp.status().is_success() {
        return Err(format!("MET Norway 月亮返回 HTTP {}", resp.status().as_u16()));
    }
    let v: Value = resp.json().await.map_err(|e| format!("MET Norway 月亮解析失败：{e}"))?;
    let p = v.get("properties").cloned().unwrap_or(Value::Null);
    let get_time = |key: &str| -> String {
        p.get(key)
            .and_then(|x| x.get("time"))
            .and_then(|x| x.as_str())
            .map(hhmm_iso)
            .unwrap_or_default()
    };
    let moonrise = get_time("moonrise");
    let moonset = get_time("moonset");
    let high_moon = get_time("high_moon");
    let phase_angle = p.get("moonphase").and_then(|x| x.as_f64());
    if moonrise.is_empty() && moonset.is_empty() && high_moon.is_empty() && phase_angle.is_none() {
        return Err("MET Norway 月亮数据为空".to_string());
    }
    Ok(MoonInfo {
        date: date.to_string(),
        moonrise,
        moonset,
        phase_angle,
        high_moon,
        source: "MET Norway Sunrise 3.0".to_string(),
    })
}

#[tauri::command]
pub async fn get_meteo_extra(
    lat: f64,
    lon: f64,
    date: String,
    offset: String,
) -> Result<MeteoExtra, String> {
    let days = fetch_open_meteo_days(lat, lon).await?;
    let moon = fetch_moon(lat, lon, date.trim(), if offset.trim().is_empty() { "+00:00" } else { offset.trim() })
        .await
        .ok();
    Ok(MeteoExtra {
        days,
        moon,
        source: "Open-Meteo + MET Norway".to_string(),
    })
}

/* --------------------------- 30 年气候常年值 --------------------------- */

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Normals {
    pub month: u32,
    pub normal_high: Option<f64>,
    pub normal_low: Option<f64>,
    pub years: String,
    pub model: String,
    pub source: String,
}

/// 用 Open-Meteo Climate API（MRI_AGCM3_2_S，1991–2020）计算指定月份的日最高/最低气温常年平均。
#[tauri::command]
pub async fn get_climate_normals(lat: f64, lon: f64, month: u32) -> Result<Normals, String> {
    if !(1..=12).contains(&month) {
        return Err("月份参数无效".to_string());
    }
    let c = client(25)?;
    let resp = c
        .get("https://climate-api.open-meteo.com/v1/climate")
        .header("User-Agent", OPEN_UA)
        .query(&[
            ("latitude", format!("{lat}")),
            ("longitude", format!("{lon}")),
            ("start_date", "1991-01-01".to_string()),
            ("end_date", "2020-12-31".to_string()),
            ("models", "MRI_AGCM3_2_S".to_string()),
            ("daily", "temperature_2m_max,temperature_2m_min".to_string()),
        ])
        .send()
        .await
        .map_err(|e| format!("Open-Meteo Climate 请求失败：{e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Open-Meteo Climate 返回 HTTP {}", resp.status().as_u16()));
    }
    let v: Value = resp.json().await.map_err(|e| format!("Open-Meteo Climate 解析失败：{e}"))?;
    let d = v.get("daily").cloned().unwrap_or(Value::Null);
    let dates = d.get("time").and_then(|x| x.as_array()).cloned().unwrap_or_default();
    let highs = d.get("temperature_2m_max").and_then(|x| x.as_array()).cloned().unwrap_or_default();
    let lows = d.get("temperature_2m_min").and_then(|x| x.as_array()).cloned().unwrap_or_default();
    let mm = format!("-{:02}-", month);
    let mut hs = 0.0f64;
    let mut ls = 0.0f64;
    let mut hn = 0usize;
    let mut ln = 0usize;
    for (i, dt) in dates.iter().enumerate() {
        let s = match dt.as_str() {
            Some(s) => s,
            None => continue,
        };
        if s.len() < 8 || &s[4..8] != mm {
            continue;
        }
        if let Some(x) = highs.get(i).and_then(|x| x.as_f64()) {
            if x.is_finite() && x > -90.0 {
                hs += x;
                hn += 1;
            }
        }
        if let Some(x) = lows.get(i).and_then(|x| x.as_f64()) {
            if x.is_finite() && x > -90.0 {
                ls += x;
                ln += 1;
            }
        }
    }
    if hn == 0 && ln == 0 {
        return Err("气候常年值为空".to_string());
    }
    let round1 = |x: f64| (x * 10.0).round() / 10.0;
    Ok(Normals {
        month,
        normal_high: if hn > 0 { Some(round1(hs / hn as f64)) } else { None },
        normal_low: if ln > 0 { Some(round1(ls / ln as f64)) } else { None },
        years: "1991–2020".to_string(),
        model: "MRI_AGCM3_2_S".to_string(),
        source: "Open-Meteo Climate".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    // 常州坐标，验证真实网络返回的字段与前端约定一致
    const LAT: f64 = 31.8118;
    const LON: f64 = 119.9703;

    #[test]
    fn air_detail_real_response() {
        let d = tauri::async_runtime::block_on(get_air_detail(LAT, LON)).expect("air detail");
        assert!(!d.now.time.is_empty(), "time empty");
        assert!(d.now.pm25.is_some() || d.now.pm10.is_some(), "no particulates");
        assert!(d.now.european_aqi.is_some() || d.now.us_aqi.is_some(), "no aqi");
        assert!(!d.hourly.is_empty(), "no hourly");
        eprintln!(
            "air now: time={} pm25={:?} pm10={:?} eu={:?} us={:?} hourly={} pollen={}",
            d.now.time, d.now.pm25, d.now.pm10, d.now.european_aqi, d.now.us_aqi, d.hourly.len(), d.pollen.len()
        );
    }

    #[test]
    fn meteo_extra_real_response() {
        let d = tauri::async_runtime::block_on(get_meteo_extra(
            LAT,
            LON,
            "2026-12-23".to_string(),
            "+08:00".to_string(),
        ))
        .expect("meteo extra");
        assert!(d.days.len() >= 10, "days too few: {}", d.days.len());
        let any_sun = d.days.iter().any(|x| x.sunshine_min.is_some());
        assert!(any_sun, "no sunshine_min parsed");
        if let Some(m) = &d.moon {
            eprintln!("moon: rise={} set={} phase={:?}", m.moonrise, m.moonset, m.phase_angle);
        }
        eprintln!(
            "extra days={} first={} last={} moon={}",
            d.days.len(),
            d.days.first().map(|x| x.date.as_str()).unwrap_or(""),
            d.days.last().map(|x| x.date.as_str()).unwrap_or(""),
            d.moon.is_some()
        );
    }

    #[test]
    fn climate_normals_real_response() {
        let d = tauri::async_runtime::block_on(get_climate_normals(LAT, LON, 12)).expect("normals");
        assert_eq!(d.month, 12);
        assert!(d.normal_high.is_some() && d.normal_low.is_some(), "normals empty");
        assert!(d.normal_high.unwrap() > d.normal_low.unwrap(), "high <= low");
        eprintln!("normals: high={:?} low={:?} years={} model={}", d.normal_high, d.normal_low, d.years, d.model);
    }
}