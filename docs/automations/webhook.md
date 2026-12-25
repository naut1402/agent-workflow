# Webhook trigger — kích hoạt automation từ hệ thống ngoài

Script, cron ngoài, CI hoặc agent khác gọi một URL để chạy một automation rule.

## 1. Thiết lập

1. Tạo rule có trigger **Webhook** (màn hình Automations, hoặc `create_automation` của MCP với `{ "kind": "webhook" }`).
2. Lưu rule → dialog hiện URL. Bấm **Tạo secret** và sao chép ngay: secret chỉ hiện một lần.
3. Khai URL + secret ở hệ thống gọi.

Mở lại dialog bằng nút hình mắt xích ở hàng của rule. Mỗi rule có một URL và một secret, kể cả khi khai nhiều trigger webhook.

## 2. Endpoint

`POST /api/hooks/:projectId/:automationId` — `projectId` là id trong registry, không phải đường dẫn.

```bash
curl -X POST "https://<dashboard>/api/hooks/<projectId>/<automationId>" \
  -H "Authorization: Bearer $WEBHOOK_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"ref":"main","repo":{"name":"demo"}}'
```

- **Secret** gửi qua `Authorization: Bearer …` hoặc `X-Webhook-Token: …`. Không nhận secret trên query string.
- **Body** là `application/json` hoặc rỗng, tối đa 256 KiB.
- **Không chờ kết quả** — trả `202` ngay khi rule bắt đầu; theo dõi ở tab Lịch sử thực thi bằng `runId`.

| Status | Thân | Khi nào |
|---|---|---|
| `202` | `{ "accepted": true, "runId": "…" }` | Rule đã được kích hoạt |
| `400` | `{ "error": "invalid JSON body" }` | JSON hỏng |
| `401` | `{ "error": "unauthorized" }` | Thiếu / sai secret, chưa tạo secret, project hoặc rule không tồn tại — cùng một thân lỗi để không lộ rule nào có thật |
| `404` | `{ "error": "webhook not found" }` | Đúng secret nhưng rule đang tắt hoặc không còn trigger webhook |
| `409` | `{ "error": "busy" }` | Lần chạy trước của rule chưa xong — bên gọi tự gửi lại, dashboard không xếp hàng |
| `413` | `{ "error": "payload too large" }` | Body vượt 256 KiB |
| `415` | `{ "error": "content-type must be application/json" }` | Có body nhưng không phải JSON |
| `429` | `{ "error": "rate limit exceeded" }` | Vượt rate-limit chung của dashboard |

## 3. Secret

- **Tạo / xoay**: `POST /api/automations/:id/webhook-secret` (đi qua JWT của dashboard như các route quản lý khác) → `{ "secret", "url" }`. `url` là path; giao diện ghép với origin đang mở. Xoay làm secret cũ hết hiệu lực ngay.
- **Lưu trữ**: chỉ lưu SHA-256, ở `registryHome()/automations/<projectId>/webhook-secrets.json`. Không ghi vào file rule YAML vì data root của project có thể được commit.
- **Vòng đời**: xoá rule thì xoá secret. Tắt rule hoặc bỏ trigger webhook thì giữ secret — bật lại là dùng được; muốn vô hiệu hẳn thì xoay secret.
- **Mất `registryHome()`** (vd container không mount volume) là mất secret: tạo lại và cập nhật bên gọi.

## 4. Dùng body trong action

| Biến | Giá trị |
|---|---|
| `{{trigger.kind}}` | `webhook` |
| `{{trigger.body}}` | Toàn bộ body dạng JSON; rỗng khi request không có body |
| `{{trigger.body.repo.name}}` · `{{trigger.body.commits.0.id}}` | Trường lồng nhau, phần tử mảng theo chỉ số |

- Path không tra được thì giữ nguyên `{{…}}`. Tên trường chỉ gồm chữ, số và `_` (trường có dấu `-` không tra được).
- Header của request không vào biến và không được ghi lại.

> [!WARNING]
> <span style="color:#d29922">Body là dữ liệu từ bên ngoài. Đưa vào `prompt` của bước chạy task thì nội dung đó có thể điều khiển agent; đưa vào `params` của bước `runCommand` thì có thể thêm tham số lệnh, và trên Windows (chạy qua `cmd.exe`) có thể chèn cả lệnh. Chỉ dùng `{{trigger.body…}}` ở hai chỗ này khi tin được nguồn tạo ra nội dung, không chỉ tin bên giữ secret.</span>

## 5. Mở ra ngoài mạng nội bộ

- Route không đi qua JWT của dashboard; secret của rule là lớp xác thực duy nhất. Dùng HTTPS ở reverse proxy.
- Rate-limit mặc định tắt: bật qua `PUT /api/security-config` (`rateLimit.enabled`), thêm mức riêng ở `rateLimit.routes` với `pattern: "/api/hooks/"`.
- Reverse proxy chỉ nên mở `/api/hooks/` ra ngoài, và nên tự giới hạn kích thước body: dashboard đọc hết request vào bộ nhớ trước khi xác thực.

## 6. Chưa hỗ trợ

- **Chữ ký HMAC kiểu GitHub (`X-Hub-Signature-256`)** — tính HMAC cần secret gốc, trong khi dashboard chỉ lưu hash. Webhook GitHub không gửi được header Bearer, nên gọi từ một bước `curl` trong GitHub Actions.
- **Chống gửi lặp (idempotency key)** — hai request nối tiếp nhau khi rule đã chạy xong thì chạy hai lần.
