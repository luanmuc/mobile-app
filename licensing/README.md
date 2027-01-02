# licensing/ —— 离线授权的公开产物

本目录只放**可以公开**的授权数据，供 App 拉取。R184 起 App 会并行拉取 raw.githubusercontent.com 与 5 个国内镜像（jsDelivr cdn/fastly/gcore、gh-proxy.com、ghfast.top），所有清单都经内置公钥验签并取最高 seq，镜像被篡改不会被采纳。

| 文件 | 内容 |
|---|---|
| `revoked.json` | 签名后的吊销清单：`LXREV1.<base64url(json)>.<base64url(sig)>`；json 为 `{ v, seq, updatedAt, devices, licenses }` |
| `upgrades.json` | 签名后的升级授权清单：`LXUPG1.<base64url(json)>.<base64url(sig)>`；json 为 `{ v, seq, updatedAt, defaultAllow:false, allowLicenses, allowDevices, denyLicenses, denyDevices, releases }`；默认全部拒绝，仅默认列表（及单版本白名单）中的激活授权可收到升级 |

- 私钥**不在**这里，也不在仓库任何位置（在发布者本机 `~/.lx-license/license.key`）；签发默认生成的激活二维码保存在本机 `~/.lx-license/qr/<授权ID>.png`（同样不进仓库）。
- 修改方式：用 `scripts/license/lx-license.mjs revoke|publish` 或 `upgrade allow|deny|remove|publish` 生成后提交，**不要手改**（手改会破坏签名）。
- 设计和操作手册见 [docs/LICENSE_SYSTEM.md](../docs/LICENSE_SYSTEM.md)。
