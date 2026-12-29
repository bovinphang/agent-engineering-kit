# AEK V0.3 团队服务

服务独立于根 CLI 发布。在 apps/server 下执行 `npm ci --ignore-scripts`、`npm run build`、`npm start`。需要 Node.js 22+ 和 PostgreSQL，实测 PostgreSQL 17。首次启动对独立数据库执行 [001-platform.sql](migrations/001-platform.sql)。备份后再升级。复用已有数据库时保留相同的身份颁发方与组织标识。

## 服务配置

敏感值由部署环境注入，不在仓库、浏览器或命令历史中保存。默认仅监听 127.0.0.1:8787，在 HTTPS 反向代理下将同源 /api 转发至服务，根路径提供 Web 静态资源。代理应限制请求速率和连接数，禁用响应缓存与鉴权头日志。

| 变量 | 内容 |
| --- | --- |
| HOST、PORT | 服务绑定地址与端口，默认仅供本机访问 |
| DATABASE_URL | PostgreSQL 连接串，远端使用验证服务端证书的 TLS，部署账号仅能管理独立应用库 |
| OIDC_ISSUER、OIDC_AUDIENCE、OIDC_JWKS_URL | 受信 HTTPS 颁发地址、专用于本 API 的受众、HTTPS 公钥集地址 |
| AEK_PROJECT_BINDINGS | 管理员接入白名单，JSON 数组，每条限定 org、admin、repository、workflow |
| GITHUB_TOKEN | 仅服务端持有。限制到已批准仓库，读取 Actions、提交及仓库文件并写入提交状态。候选代码不得获得该凭据 |
| AEK_WORKFLOW_SHA256 | 受保护工作流文件的原始 Git blob 内容 SHA-256 十六进制小写摘要 |
| AEK_REQUIRED_JOBS | 逗号分隔的必需 job 展示名，区分大小写，禁止模糊匹配，例如 build-test,contract-test |

示例接入白名单为 `[{"org":"example","admin":"maintainer","repository":"example/app","workflow":".github/workflows/verify.yml"}]`。单服务实例共用一个工作流摘要和一组必需 job，多个项目必须使用相同的受保护模板。每个仓库只能创建一个项目。绑定不能在项目设置中替换。白名单控制新建，已接入项目的撤权由管理员在成员设置中执行。

客户端使用 Authorization Bearer 访问令牌。服务校验签名、iss、aud、exp、iat、sub、org、kind，支持 RS256、ES256、EdDSA。身份系统必须管理 sub、org 与 kind，kind 仅接受 human 或 service。审批人还须具有受信、唯一、不可由本人改写的 github_login 声明。同一组织的 sub 必须稳定且唯一。失效前的令牌仍可使用，因此身份系统应限制有效期并及时在项目中撤权。服务身份不得审批、建项目或导出审计。

## 可信工作流接入

1. 由管理员在仓库外审查工作流、校验器、依赖和引用的 Actions。固定可信依赖与验证入口。候选仓库中的任意脚本不能作为唯一的可信校验器。采用独立 runner 隔离执行，禁止写入提交状态，禁止暴露服务密钥。
2. 在可信 Git 副本中用 Bash 运行 `git show "$TRUSTED_SHA:.github/workflows/verify.yml" | sha256sum`。先确认 TRUSTED_SHA 是已批准的完整提交，工作流路径与绑定一致且文件存在。将结果首列置于 AEK_WORKFLOW_SHA256。不能根据候选自报值自动更新。修改摘要或必需任务后重启实例，对账或下次复验会使旧批准失效。
3. 仅接受同仓库 push 对应的 Actions 运行编号。服务核对源仓库、分支、工作流路径及摘要、完整提交、尝试编号、提交者及触发者。结果有效期 24 小时。必需 job 各出现一次且所有步骤成功。当前仅支持 100 个 job 以内的运行。若登录名、作业或来源信息缺失，阻止放行。
4. 通过 Web 创建项目并授予开发者、审批人与审计员角色。CLI 用 AEK_TEAM_URL、AEK_PROJECT_ID 和 AEK_TEAM_TOKEN 接入。同步时仅提交状态和摘要，首次序号 1、版本 0，后续按当前运行版本与下一序号提交。请求冲突请刷新状态。变更提交后重新同步，驳回的提交不得再次使用。
5. 团队服务在事务内保存审计和待回写结果。后台定期复验活动候选并分批写入 AEK/team 提交状态。失败写入保留重试记录，回写前再次核验批准。运行列表反映最近检查快照，超过两分钟显示无法核验。实际交付必须重新查询 gate。GET gate 的实时复验仅在请求内计算，不改变审批、审计或待回写队列。显式刷新、提交和后台对账负责保存复验结果。服务中断时旧绿色检查可能仍显示在仓库。
6. 管理员须在仓库配置受保护分支、指定允许写入的应用、限制绕过权限并独立核验合并候选。未完成仓库规则与实际拒绝合并验证前，平台仅提供交付判定。CLI 提供的本地审查和交付摘要是附加约束，重要独立审查应同时在受保护 CI 中验证。服务不会替用户配置远程仓库规则。

## 权限与审计

所有接口以 /api 为前缀。组织与项目授权在数据库查询和每次操作内校验。POST /projects 接入；PUT /projects/:id 使用 version 与 reason 更新设置。GET /projects/:id/runs 查询运行；POST 同路径同步。运行下的 POST decisions、POST refresh 和 GET gate 分别记录决策、刷新、执行实时核验。决策需要 requestId、version、decision 和 reason。旧版本返回 409，原决定重放返回最新候选与 replayedDecision。服务不接收源码或原始日志。

项目成员可查看审计。POST /projects/:id/audit/export 仅限人工审计员，导出省略成员列表、自由文本理由、GitHub 身份、外链等字段，保留决策者的组织身份以便追溯。保留天数限制查询与导出窗口，不自动物理删除。长期归档、数据库级删除策略与防篡改存储由部署方独立管理。单实例使用项目行锁串行化相同项目的写入与外部复验，慢速 GitHub 连接可能增加等待时间。

## 检验与恢复

`npm test` 包含真实签名令牌校验、团队判定及 GitHub 协议测试。通过 AEK_TEST_DATABASE_URL 指向可创建临时 schema 的专用测试库，可追加 PostgreSQL 集成测试与 CLI 真实同步测试（先在仓库根目录执行 npm run build），否则该项显示跳过。测试只操作随机隔离 schema。GitHub 接口为模拟响应，OIDC 使用临时签名密钥。

停写后对原库执行备份，另建空库恢复。以下示例使用 PostgreSQL 服务别名和本机受保护的连接配置，备份包含敏感项目数据，需加密存储。

~~~sh
pg_dump -Fc -f aek.dump -d 'service=aek_source'
pg_restore --exit-on-error --no-owner --no-acl -d 'service=aek_restore' aek.dump
~~~

在两个库分别核对项目、运行、审计和待回写表的记录数以及按 id 排序的审计快照。恢复后先在隔离环境验证角色、审批人数和失效保护，确认原实例停止回写再切换。开发验收使用 PostgreSQL 17 的独立数据库完成 pg_dump 与 pg_restore，原库与恢复库的 1 个项目、2 个运行、6 条审计及审计快照聚合摘要一致。
