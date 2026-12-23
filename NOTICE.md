# Lumen Weather · 第三方组件与数据来源声明

Lumen Weather 是非官方的个人天气客户端，与 Microsoft、MSN、Open-Meteo、MET Norway、高德地图等均无隶属或合作关系。应用名称、界面与源代码版权归 Lumen Weather Contributors 所有（MIT License，见 `LICENSE`）。

## 数据来源

- **MSN 天气**（`www.msn.cn/zh-cn/weather/forecast/`）：主天气数据源，通过解析公开网页内嵌 JSON 获取实况、逐时、十日、空气质量、预警、分钟级降水、生活指数、日出日落与月相。MSN 及相关商标、天气数据归 Microsoft 及其数据提供方所有；本项目仅供个人学习与日常参考，未获得商业再分发授权。若你将本项目用于商业用途或公开服务，请自行确认数据源条款，或替换为已获授权的天气 API。
- **Open-Meteo**（https://open-meteo.com/）：补充污染物明细、AQI 逐时、11–16 日延伸预报、日照与气候常年值。免费 API 一般限非商业使用且要求署名，商业使用需遵守 Open-Meteo 的订阅与许可条款。
- **MET Norway Sunrise 3.0（Moon）**（https://api.met.no/）：补充月出/月落时间与月相角度；数据来自挪威气象研究所（MET Norway），按其 CC BY 4.0 / 开放数据条款使用并署名。
- **高德地图公开瓦片**：仅用于选点预览；瓦片版权归高德地图所有，公开分发或商业使用请遵守高德开放平台条款或替换底图。

天气预警与提醒仅用于日常参考，**不构成生命安全、航海、航空或其他专业决策依据**，请以当地气象主管部门发布的信息为准。

## 界面与设计参考

- [Breezy Weather](https://github.com/breezy-weather/breezy-weather)：本项目的圆角卡片、胶囊标签页、信息层级与功能规划参考了 Breezy Weather 的界面与公开文档；仅学习其设计语言，未复制其源代码或图标资源。Breezy Weather 采用 GPL 系 copyleft 许可证，如后续复用其代码或素材，需遵循其许可证要求。

## 前端依赖与资产

- **Leaflet 1.9.4** — BSD-2-Clause License，https://leafletjs.com/
- **Instrument Serif** — SIL Open Font License 1.1
- **Inter** — SIL Open Font License 1.1
- **Noto Serif SC** — SIL Open Font License 1.1
- 城市坐标库源自 [88250/city-geo](https://github.com/88250/city-geo)，木兰宽松许可证 v2；已转换为 WGS84 并内置于 `data/places.json`。
- 其余天气图标、界面图标与品牌图形为本项目自绘 SVG / PNG。

## 开源许可说明

- 本项目源代码采用 **MIT License**。
- 上述第三方数据、商标、字体与库仍归各自权利人所有，本项目不授予超出其原有许可证的权利。
- 本项目不包含 Android 发布签名密钥库与密码；请勿将任何 `.jks`、`keystore.properties` 或本地环境文件提交到仓库。