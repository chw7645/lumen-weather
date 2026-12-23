# Lumen Weather · 天气刊（v2.0.0）

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

一款用 **Tauri 2 + Rust** 打包的 Windows 桌面 / Android 天气软件：主数据源为 MSN 天气，界面为暖纸杂志排版与圆角卡片结合的欧美简洁风（浅色 / 深色双主题）——暖纸底色、墨色文字、细线分隔、衬线大字号，零广告、零登录。v2.0 参考开源项目 [Breezy Weather](https://github.com/breezy-weather/breezy-weather) 的功能与视觉语言进行升级：MSN 没有的数据（空气质量污染物明细、11–16 日延伸、气候常年值、月出月落等）由 Open-Meteo 与 MET Norway 补充，并在界面中逐块标注来源。

## v2.0 功能

- **多城市收藏与切换**：最多 8 个收藏城市，顶部城市条一键切换；每城独立离线缓存
- **当前位置**：IP 地理接口（ipwho.is / api.ip.sb）城市级粗略定位，不读取 GPS
- **实况与 6 张洞察卡**：温度、体感、湿度、风/阵风、气压、能见度、紫外线、云量、露点、降水概率、空气质量、月相；洞察卡点击打开说明浮层（刻度、健康建议、来源）
- **逐时趋势（10 个标签）**：综合 / 降水 / 风 / 体感 / 紫外线 / 湿度 / 气压 / 云量 / 能见度 / 空气质量；折线、双线、柱状与颜色区分，点击小时看详情
- **逐日预报（7 个标签）**：综合 / 降水 / 风 / 体感 / 紫外线 / 空气质量 / 日照；温度图叠加 1991–2020 气候常年值参考线（缺失时回退 10 日均值），展开某日可看白天/夜间双卡片与完整体感、湿度区间、露点、气压、能见度、雨雪量、AQI、日出日落、月相
- **空气质量**：AQI 标尺 + 6 项污染物明细（PM2.5 / PM10 / O₃ / NO₂ / SO₂ / CO，附 WHO 24h 参考倍数）+ 花粉（有数据时显示）+ 48 小时逐时 AQI
- **日月信息**：日出日落轨迹 + 月出/月落/月相照亮条
- **11–16 日延伸预报**：Open-Meteo 16 日数据补齐 MSN 十日之后的 6 天，卡片明确标注「Open-Meteo · 非 MSN」
- **分钟级降水 / 气象预警 / 生活指数**：保持 MSN 原生数据
- **首页模块化**：逐时、十日预报·空气·日月、实况洞察、分钟级降水、11–16 日延伸、生活指数 6 个模块可开关并上下排序
- **提醒**：气象预警、短时降雨、每日天气简报、明日预报；Windows 应用运行期间通过系统 Toast 提醒，Android 由 JobScheduler（约 15 分钟）后台检查并本地通知，每日/明日提醒按设置时间触发并当日去重
- **单位与格式**：温度 °C/°F、风速 km/h / m/s / mph、降水 mm/in、气压 hPa / inHg / mmHg、能见度 km/mi、24/12 小时制，即时生效并持久化
- **数据新鲜度与离线体验**：更新时间与「刚刚更新 / X 分钟前更新」、刷新失败保留缓存并提示、下拉刷新、每 10 分钟自动刷新
- **地图选位置**：搜索 + 可交互地图选点；内置全国省市区县离线检索（3344 条）与海外地点（Open-Meteo 地理编码）
- **主题切换**：跟随系统 / 浅色 / 深色；Windows 同步原生窗口主题，Android 原生读取系统 uiMode 并同步状态栏/导航栏与桌面小组件
- **Android 桌面小组件 + 单色主题图标**
- **关于与更新**：版本、本版更新、数据来源与隐私说明、Breezy Weather 设计参考致谢、手动检查更新（可用 `LUMEN_UPDATE_URL` 编译期环境变量注入更新源）

## 数据来源说明

- **MSN 天气（主数据源）**：抓取 `www.msn.cn/zh-cn/weather/forecast/` 页面内嵌 `redux-data` JSON，提供实况、逐时、十日、AQI、预警、分钟级降水、生活指数、日出日落与月相。界面统一标注「MSN 天气」。
- **Open-Meteo Air Quality**：污染物浓度、欧洲/美国 AQI、48 小时 AQI、花粉（补充 MSN 空气质量明细）。
- **Open-Meteo Forecast**：11–16 日延伸预报、日照时长与昼长。
- **Open-Meteo Climate（MRI_AGCM3_2_S）**：1991–2020 气候常年高/低温均值（参考线，本地缓存 30 天）。
- **MET Norway Sunrise 3.0（Moon）**：月出/月落时间与月相角度。
- 补充数据全部在前端界面明确标注来源；补充源请求失败时自动隐藏对应区块并回退，不影响 MSN 主数据展示。
- 地名搜索：内置全国省市区县坐标库（[88250/city-geo](https://github.com/88250/city-geo)，木兰宽松许可证 v2）+ Open-Meteo Geocoding；地图底图：高德公开瓦片。
- 网络 TLS：Windows 使用系统 SChannel（`native-tls`），Android 使用纯 Rust `rustls`。

> 仅供个人学习与日常参考；MSN 页面结构若调整，解析逻辑（`src/weather.rs`）可能需要同步更新。

## 目录结构

```
Lumen Weather/                 本地工作区（仓库外的工具链与产物目录不提交）
├─ lumen-weather/              源码仓库（本目录）
│  ├─ src/
│  │  ├─ lib.rs               跨平台入口（桌面与 Android 共用）与命令注册
│  │  ├─ main.rs              桌面入口
│  │  ├─ weather.rs           MSN 天气抓取与解析
│  │  ├─ extras.rs            补充数据（Open-Meteo 空气/延伸/气候常年值、MET Norway 月出月落）
│  │  └─ places.rs            城市搜索与地图落点反查
│  ├─ data/places.json        内置城市坐标库
│  ├─ ui/                     页面骨架、样式、脚本、图标、本地字体与 Leaflet
│  ├─ icons/                  应用图标（png / ico / Android 各密度）
│  ├─ capabilities/           Tauri 权限
│  ├─ gen/android/            Tauri Android 工程（仅保留源码与 Gradle 配置）
│  ├─ build.ps1               Windows 一键构建脚本
│  ├─ build-android.ps1       Android APK 一键构建脚本
│  └─ tauri.conf.json
├─ tools/                     本地构建工具链（不提交；Rust GNU、JDK、Android SDK/NDK 等）
├─ build/                     构建缓存与中间产物（首次构建自动生成，可随时删除）
└─ release/
   ├─ windows/                Lumen Weather.exe + WebView2Loader.dll + 使用说明.txt
   └─ android/                Lumen Weather.apk + Android 使用说明.txt
```

## 构建

本地开发时，打包脚本默认采用仓库同级的 `tools/`、`build/`、`release/` 目录布局（仓库位于 `Lumen Weather/lumen-weather`，工具链位于 `Lumen Weather/tools`，缓存位于 `Lumen Weather/build`，产物位于 `Lumen Weather/release`）。如目录不同，请调整脚本顶部的路径变量，或直接使用标准 Tauri 命令：

```powershell
cd "Lumen Weather/lumen-weather"
pwsh -NoProfile -File .\build.ps1          # Windows：编译 release → ..\release\windows
pwsh -NoProfile -File .\build.ps1 bundle   # Windows：编译并生成 NSIS 安装包
pwsh -NoProfile -File .\build-android.ps1  # Android：release 签名 APK（arm64-v8a）→ ..\release\android
```

```bash
cargo build --release
cargo tauri android build --apk --target aarch64
```

- 构建脚本要求 **PowerShell 7**（`pwsh`），并已加 `#requires -Version 7.0`。
- Windows 桌面通知直接调用系统 WinRT `ToastNotificationManager`，优先使用 PowerShell 7 已注册的通知身份（缺失时回退系统 PowerShell 身份），不启动 `powershell.exe` 进程。
- Android 最低支持 Android 7.0（API 24），targetSdk 37，仅打包 arm64-v8a。
- 签名密钥库：`gen/android/keystore/lumen-release.jks` + `gen/android/keystore.properties`（**不提交到仓库**；自行构建时需生成并保留同一密钥以便覆盖安装）。
- Gradle wrapper 可指向本地分发包，也可改回官方 `distributionUrl`。

## 开源与数据源声明

- 源代码采用 **MIT License**；第三方组件、字体、地图与数据来源见 [`NOTICE.md`](NOTICE.md)。
- 主数据源为 MSN 天气公开页面解析，**仅供个人学习与日常参考**。MSN 未提供公开个人 API，其条款与底层数据授权可能限制再分发或商业使用；如需商用或公开服务，请先确认授权并替换为具备合法授权的数据源。
- 补充数据源 Open-Meteo 与 MET Norway 的免费接口通常要求署名且限非商业使用，请遵守各自条款；高德瓦片仅用于选点预览，可自行替换为 OpenStreetMap / MapLibre。
- 本项目与 Microsoft、MSN、Open-Meteo、MET Norway、高德地图均无关联；界面设计参考 [Breezy Weather](https://github.com/breezy-weather/breezy-weather)，未复制其代码或图标资源。
- 天气与预警信息仅供参考，不作为生命安全或专业决策依据。

## 与 Breezy Weather 的边界

参考并实现了其圆角卡片、胶囊标签页、图标引导信息块、柔和色块、趋势多标签、详情说明浮层、气候常年值、污染物明细、月出月落、首页模块化等能力；Breezy 的 50+ 数据源、第三方图标包、Gadgetbridge/数据共享、完整多语言与 Material 3 Compose 客户端未复刻。Windows 托盘与迷你窗未实现。