# Plugin Claude Code

Mode **Plugins** quản lý marketplace và plugin mà Claude Code CLI dùng khi chạy job. Dashboard không có danh sách plugin riêng: mọi thứ đọc và ghi qua `claude plugin …`, nằm trong cấu hình Claude của máy chạy dashboard.

---

## 1. Thao tác

| Việc | Cách làm |
|---|---|
| Thêm marketplace | Nút **+** ở cột trái, nhập `owner/repo` (GitHub) hoặc URL `https://` tới repo git / file `marketplace.json` |
| Cài plugin | Chọn marketplace → tab **Có thể cài** → nút tải xuống |
| Bật / tắt / gỡ / cấu hình | Tab **Đã cài** |
| Lấy danh sách plugin mới | Nút cập nhật cạnh tên marketplace |

Ví dụ: thêm `naut1402/cc-plugin` rồi cài các plugin cần dùng trong marketplace đó.

- **Có hiệu lực từ job chạy sau** — job đang chạy giữ plugin đã nạp lúc bắt đầu.
- **Plugin chạy được lệnh trên máy này** — chỉ thêm marketplace bạn tin.
- **Xoá marketplace gỡ luôn plugin cài từ đó**, kèm cấu hình và dữ liệu của plugin.
- **Ô nhạy cảm** (token, mật khẩu) không bao giờ hiện lại giá trị; để trống là giữ nguyên.

---

## 2. API

Mọi route đi qua cùng lớp xác thực với các `/api/*` khác.

| Route | Body / query | Trả về |
|---|---|---|
| `GET /api/plugins/status` | — | `{ mode, writable }` |
| `GET /api/plugins/marketplaces` | — | `{ marketplaces: [{ name, source, location }] }` |
| `POST /api/plugins/marketplaces` | `{ source }` | `{ name }` |
| `DELETE /api/plugins/marketplaces/:name` | — | `{ name }` |
| `POST /api/plugins/marketplaces/:name/update` | — | `{ name }` |
| `GET /api/plugins` | `?marketplace=&q=&limit=` (mặc định 200, tối đa 500) | `{ installed, available, total, catalogs }` |
| `POST /api/plugins/{install,uninstall,enable,disable}` | `{ plugin: "name@marketplace" }` | `{ plugin }` |
| `GET /api/plugins/options` | `?plugin=` | `{ plugin, options }`; option nhạy cảm có `value: null` |
| `PUT /api/plugins/options` | `{ plugin, values }` | `{ plugin }` |

| Mã lỗi | Khi nào |
|---|---|
| 400 | Tên, id, nguồn hoặc option không hợp lệ — CLI chưa được gọi |
| 409 | Thư mục plugin chỉ đọc |
| 502 | CLI lỗi, hết giờ (đọc 30 giây, ghi 120 giây) hoặc không có `claude`; thông điệp là dòng đầu của lỗi, tối đa 300 ký tự |

- **Nguồn bị từ chối**: đường dẫn local, `http:`, `ssh:`, `file:`, chuỗi bắt đầu bằng `-`, URL kèm user/mật khẩu, host local hoặc mạng nội bộ.
- **Danh sách plugin được giữ 60 giây** trong bộ nhớ; mọi thao tác ghi làm mới lại.
- **Thao tác ghi chạy lần lượt**, vì CLI ghi đè nguyên file cấu hình.

---

## 3. Giới hạn

- **Chỉ plugin ở scope `user`** — plugin cài riêng cho một project và plugin dựng sẵn của Claude Code không hiện ở đây.
- **Plugin cần chạy lệnh do marketplace khai để cài** bị CLI từ chối; dashboard không tự đồng ý thay người dùng. Cài bằng tay qua `claude plugin install`.
- **Repo riêng tư** cần git trong máy chạy dashboard đã đăng nhập (Docker: `GH_TOKEN`).
- **Windows** cần bản `claude.exe`; bản cài qua npm (`claude.cmd`) không chạy được vì dashboard không gọi qua shell.

---

## 4. Chế độ `host` và `managed` (Docker)

Đặt bằng `DASHBOARD_PLUGINS_MODE` trong `docker/.env`, áp dụng khi container khởi động lại.

| | `host` (mặc định) | `managed` |
|---|---|---|
| Thư mục plugin | `~/.claude/plugins` của host, mount chỉ đọc | `claude-plugins/` trong volume `dashboard-home` |
| Cài / sửa từ dashboard | Không, giao diện khoá nút ghi | Có |
| Plugin mới cài ở host | Thấy ngay | Không tự sang |

Khi container khởi động ở `managed`, `docker/entrypoint.sh` làm lần lượt:

1. **Lần đầu** — chép plugin của host vào volume, đổi đường dẫn trong `known_marketplaces.json` và `installed_plugins.json` sang thư mục trong container, rồi lưu trạng thái.
2. **Các lần sau** — `settings.json` và `.credentials.json` vẫn chép từ host, sau đó phần plugin (`enabledPlugins`, `extraKnownMarketplaces`, `pluginConfigs`, `pluginSecrets`) được thay bằng bản đã lưu.

Trạng thái nằm ở `claude-plugins-state.json` trong volume, cập nhật sau mỗi thao tác ghi từ dashboard.

- **File trạng thái chứa secret của plugin dạng chữ thường**, quyền `0600`, giống cách Claude Code CLI lưu trong `.credentials.json`. Thiếu nó thì mỗi lần tạo lại container phải nhập lại token của plugin.
- **Chạy `claude plugin …` bằng tay trong container** không cập nhật file trạng thái; thay đổi mất ở lần khởi động sau, trừ khi có thêm một thao tác ghi từ dashboard.
- **Bước này lỗi không chặn container khởi động** — xem dòng `WARNING` trong log.
- **Làm lại từ đầu** — xoá `claude-plugins/` và `claude-plugins-state.json` trong volume rồi khởi động lại.
