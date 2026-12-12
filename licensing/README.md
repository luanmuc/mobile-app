# licensing/ —— 离线授权的公开产物

本目录只放**可以公开**的授权数据，供 App 从 `raw.githubusercontent.com` 拉取。

| 文件 | 内容 |
|---|---|
| `revoked.json` | 签名后的吊销清单：`LXREV1.<base64url(json)>.<base64url(sig)>`；json 为 `{ v, seq, updatedAt, devices, licenses }` |

- 私钥**不在**这里，也不在仓库任何位置（在发布者本机 `~/.lx-license/license.key`）。
- 修改方式：用 `scripts/license/lx-license.mjs revoke|publish` 生成后提交，**不要手改**（手改会破坏签名）。
- 设计和操作手册见 [docs/LICENSE_SYSTEM.md](../docs/LICENSE_SYSTEM.md)。
