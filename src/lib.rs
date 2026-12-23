//! Lumen Weather 核心逻辑（桌面与 Android 共用）。
//! 桌面入口在 `src/main.rs`，移动端入口由 `run()` 上的 `mobile_entry_point` 暴露给系统。

mod extras;
mod places;
mod weather;

use serde_json::{json, Value};
use std::time::Duration;

const APP_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/// 获取指定经纬度的天气（数据来自 MSN 天气）。
/// `name` / `admin` 仅作为展示用的地名标签，天气本身严格按经纬度获取。
#[tauri::command]
async fn get_weather(
    lat: f64,
    lon: f64,
    name: Option<String>,
    admin: Option<String>,
) -> Result<weather::Weather, String> {
    weather::fetch_weather(
        lat,
        lon,
        name.as_deref().unwrap_or("").trim(),
        admin.as_deref().unwrap_or("").trim(),
    )
    .await
}

#[cfg(target_os = "android")]
fn android_plugin_call<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    command: &str,
    payload: Value,
) -> Result<Value, String> {
    use tauri::Manager;
    let handle = app.state::<system_bars::SystemBars<R>>();
    handle
        .0
        .run_mobile_plugin::<Value>(command, payload)
        .map_err(|e| format!("{e:?}"))
}

/// 读取 Android 系统当前是否处于深色模式（桌面端恒为 false）。
/// 前端在移动端「跟随系统」时优先使用该原生结果，避免 WebView 媒体查询不跟随系统。
#[tauri::command]
fn get_system_dark<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        let res = android_plugin_call(&app, "getSystemDark", json!({}))?;
        Ok(res.get("dark").and_then(|v| v.as_bool()).unwrap_or(false))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(false)
    }
}

/// 同步 Android 状态栏 / 导航栏图标深浅（桌面端为空操作）。
#[tauri::command]
fn set_system_bars<R: tauri::Runtime>(app: tauri::AppHandle<R>, dark: bool) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        android_plugin_call(&app, "setDark", json!({ "dark": dark }))?;
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, dark);
    }
    Ok(())
}

/// 请求 Android 13+ 通知运行时权限（桌面端为空操作）。
#[tauri::command]
fn request_notification_permission<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        android_plugin_call(&app, "requestNotificationPermission", json!({}))?;
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
    }
    Ok(())
}

#[cfg(all(target_os = "windows", not(target_os = "android")))]
fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

#[cfg(all(target_os = "windows", not(target_os = "android")))]
fn windows_toast(title: &str, body: &str) -> Result<(), String> {
    use windows::core::HSTRING;
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::UI::Notifications::{NotificationSetting, ToastNotification, ToastNotificationManager};

    let xml = format!(
        "<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual></toast>",
        xml_escape(title),
        xml_escape(body)
    );
    let doc = XmlDocument::new().map_err(|e| format!("系统通知初始化失败：{e}"))?;
    doc.LoadXml(&HSTRING::from(xml.as_str()))
        .map_err(|e| format!("系统通知内容生成失败：{e}"))?;
    let toast = ToastNotification::CreateToastNotification(&doc)
        .map_err(|e| format!("系统通知创建失败：{e}"))?;

    // 优先使用 PowerShell 7（Microsoft Store 版）已注册的通知身份；未安装时回退到系统自带 PowerShell 身份。
    // 直接调用 WinRT，不再启动任何 powershell.exe 进程。
    let app_ids = [
        "Microsoft.PowerShell_8wekyb3d8bbwe!App",
        "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe",
    ];
    for id in app_ids {
        if let Ok(notifier) = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(id)) {
            if matches!(notifier.Setting(), Ok(NotificationSetting::Enabled)) {
                notifier
                    .Show(&toast)
                    .map_err(|e| format!("系统通知发送失败：{e}"))?;
                return Ok(());
            }
        }
    }
    Err("系统通知不可用：请在系统设置中允许通知".to_string())
}

#[cfg(all(test, target_os = "windows", not(target_os = "android")))]
mod toast_tests {
    #[test]
    #[ignore = "手动触发的系统 Toast 冒烟测试"]
    fn system_toast_smoke() {
        super::windows_toast("Lumen Weather", "PowerShell 7 通知通道测试").unwrap();
    }
}

/// 发送本地系统通知：Android 走原生 NotificationManager，Windows 走系统 Toast。
#[tauri::command]
fn notify<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    title: String,
    body: String,
    kind: Option<String>,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        android_plugin_call(
            &app,
            "notify",
            json!({
                "title": title,
                "body": body,
                "kind": kind.unwrap_or_else(|| "general".to_string())
            }),
        )?;
        Ok(())
    }
    #[cfg(all(target_os = "windows", not(target_os = "android")))]
    {
        let _ = (app, kind);
        windows_toast(&title, &body)
    }
    #[cfg(not(any(target_os = "android", target_os = "windows")))]
    {
        let _ = (app, title, body, kind);
        Ok(())
    }
}

/// 配置 Android 后台天气监测与桌面小组件所需的信息（桌面端为空操作）。
#[tauri::command]
fn configure_background<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    alerts: bool,
    rain: bool,
    daily: bool,
    daily_time: String,
    tomorrow: bool,
    tomorrow_time: String,
    place_name: String,
    lat: f64,
    lon: f64,
    temp_unit: String,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        android_plugin_call(
            &app,
            "configureBackground",
            json!({
                "alerts": alerts,
                "rain": rain,
                "daily": daily,
                "dailyTime": daily_time,
                "tomorrow": tomorrow,
                "tomorrowTime": tomorrow_time,
                "placeName": place_name,
                "lat": lat,
                "lon": lon,
                "tempUnit": temp_unit
            }),
        )?;
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, alerts, rain, daily, daily_time, tomorrow, tomorrow_time, place_name, lat, lon, temp_unit);
    }
    Ok(())
}

/// 更新 Android 桌面小组件（桌面端为空操作）。
#[tauri::command]
fn sync_weather_widget<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    payload: String,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        android_plugin_call(&app, "syncWidget", json!({ "payload": payload }))?;
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, payload);
    }
    Ok(())
}

/// 将前端已通知过的预警 / 降雨状态同步给 Android 后台任务，避免重复提醒。
#[tauri::command]
fn mark_notified<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    alert_keys: Vec<String>,
    last_rain_at: i64,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        android_plugin_call(
            &app,
            "markNotified",
            json!({ "alertKeys": alert_keys, "lastRainAt": last_rain_at }),
        )?;
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, alert_keys, last_rain_at);
    }
    Ok(())
}

/// 可选的「使用当前位置」：通过 IP 粗略定位（不读取 GPS、不申请定位权限），
/// 再用内置城市库 / 反向地理编码转换成中文地名。
#[tauri::command]
async fn detect_location() -> Result<places::PlaceHit, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(9))
        .connect_timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| format!("初始化网络客户端失败：{e}"))?;

    let mut ip_city = String::new();
    let mut ip_region = String::new();
    let mut coords: Option<(f64, f64)> = None;

    // 首选 ipwho.is
    if let Ok(resp) = client
        .get("https://ipwho.is/")
        .header("User-Agent", APP_UA)
        .send()
        .await
    {
        if let Ok(v) = resp.json::<Value>().await {
            if v.get("success").and_then(|x| x.as_bool()) != Some(false) {
                if let (Some(lat), Some(lon)) = (
                    v.get("latitude").and_then(|x| x.as_f64()),
                    v.get("longitude").and_then(|x| x.as_f64()),
                ) {
                    coords = Some((lat, lon));
                    ip_city = v
                        .get("city")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string();
                    ip_region = v
                        .get("region")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string();
                }
            }
        }
    }

    // 备用 api.ip.sb
    if coords.is_none() {
        if let Ok(resp) = client
            .get("https://api.ip.sb/geoip")
            .header("User-Agent", APP_UA)
            .send()
            .await
        {
            if let Ok(v) = resp.json::<Value>().await {
                if let (Some(lat), Some(lon)) = (
                    v.get("latitude").and_then(|x| x.as_f64()),
                    v.get("longitude").and_then(|x| x.as_f64()),
                ) {
                    coords = Some((lat, lon));
                    if ip_city.is_empty() {
                        ip_city = v
                            .get("city")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string();
                    }
                    if ip_region.is_empty() {
                        ip_region = v
                            .get("region")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string();
                    }
                }
            }
        }
    }

    let (lat, lon) =
        coords.ok_or_else(|| "无法通过网络获取当前位置，请手动搜索或在地图上选点".to_string())?;
    let mut hit = places::locate_point(lat, lon).await;
    hit.lat = lat;
    hit.lon = lon;
    if hit.name.contains('°') || hit.admin == "地图选点" {
        if !ip_city.is_empty() {
            hit.name = ip_city;
            hit.admin = if ip_region.is_empty() {
                hit.country.clone()
            } else {
                ip_region
            };
            hit.source = "ip".to_string();
        }
    }
    Ok(hit)
}

#[tauri::command]
fn app_info() -> Value {
    json!({
        "version": env!("CARGO_PKG_VERSION"),
        "platform": std::env::consts::OS,
    })
}

fn version_parts(v: &str) -> Vec<u64> {
    v.trim_start_matches('v')
        .split(|c: char| !c.is_ascii_digit())
        .filter_map(|p| p.parse::<u64>().ok())
        .collect()
}

fn is_newer(latest: &str, current: &str) -> bool {
    let a = version_parts(latest);
    let b = version_parts(current);
    for i in 0..a.len().max(b.len()) {
        let x = a.get(i).copied().unwrap_or(0);
        let y = b.get(i).copied().unwrap_or(0);
        if x != y {
            return x > y;
        }
    }
    false
}

/// 检查更新：可通过编译期环境变量 `LUMEN_UPDATE_URL` 指向 JSON 更新清单
/// （字段：version / url / notes）。未配置时返回本地版本信息，不虚构更新源。
#[tauri::command]
async fn check_update() -> Value {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let url = option_env!("LUMEN_UPDATE_URL").unwrap_or("").trim();
    if url.is_empty() {
        return json!({
            "current": current,
            "configured": false,
            "hasUpdate": false,
            "message": format!("当前版本 {}。本应用为本地发布版本，暂未配置在线更新源，请使用新版安装包覆盖安装。", current)
        });
    }
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return json!({
                "current": current,
                "configured": true,
                "hasUpdate": false,
                "message": format!("检查更新失败：{e}")
            })
        }
    };
    match client.get(url).header("User-Agent", APP_UA).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
            Ok(v) => {
                let latest = v
                    .get("version")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let download = v
                    .get("url")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let notes = v
                    .get("notes")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                let has = !latest.is_empty() && is_newer(&latest, &current);
                let message = if has {
                    format!("发现新版本 {}（当前 {}）。{}", latest, current, notes)
                } else if latest.is_empty() {
                    "更新清单格式异常，请稍后重试。".to_string()
                } else {
                    format!("当前已是最新版本 {}。", current)
                };
                json!({
                    "current": current,
                    "latest": latest,
                    "hasUpdate": has,
                    "url": download,
                    "notes": notes,
                    "configured": true,
                    "message": message
                })
            }
            Err(e) => json!({
                "current": current,
                "configured": true,
                "hasUpdate": false,
                "message": format!("更新清单解析失败：{e}")
            }),
        },
        Ok(resp) => json!({
            "current": current,
            "configured": true,
            "hasUpdate": false,
            "message": format!("检查更新失败：HTTP {}", resp.status().as_u16())
        }),
        Err(e) => json!({
            "current": current,
            "configured": true,
            "hasUpdate": false,
            "message": format!("无法连接更新服务：{e}")
        }),
    }
}

#[cfg(target_os = "android")]
mod system_bars {
    use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
    use tauri::{Manager, Runtime};

    pub struct SystemBars<R: Runtime>(pub PluginHandle<R>);

    pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
        Builder::new("system-bars")
            .setup(|app, api| {
                let handle = api.register_android_plugin("com.lumen.weather", "SystemBarsPlugin")?;
                app.manage(SystemBars(handle));
                Ok(())
            })
            .build()
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    let builder = builder.plugin(system_bars::plugin());

    builder
        .invoke_handler(tauri::generate_handler![
            get_weather,
            extras::get_air_detail,
            extras::get_meteo_extra,
            extras::get_climate_normals,
            places::search_places,
            places::locate_point,
            set_system_bars,
            get_system_dark,
            request_notification_permission,
            notify,
            configure_background,
            sync_weather_widget,
            mark_notified,
            detect_location,
            app_info,
            check_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lumen Weather");
}