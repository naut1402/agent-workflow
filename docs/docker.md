# Docker — biến môi trường

Cấu hình môi trường khi chạy dashboard bằng Docker. Chạy nhanh: [`../README.md`](../README.md). Compose, Dockerfile, `install.sh`: [`../docker/`](../docker/) kèm [`.env.example`](../docker/.env.example).

---

## Deploy

Image của mỗi release được build trên GitHub Actions (`.github/workflows/docker.yml`) và đẩy lên `ghcr.io/naut1402/agent-workflow:<version>` (private). Server chỉ tải về, không build.

```bash
docker login ghcr.io -u <github-user>            # một lần, dán PAT classic có quyền read:packages
./docker/install.sh --runners --release=1.2.3    # tải image, thay container
./docker/install.sh --runners --release=1.2.2    # quay về bản trước
```

- **Tải xong mới thay container** — tải hỏng thì bản đang chạy không bị đụng tới.
- **`docker login` phải chạy bằng đúng user chạy `install.sh`** — dùng `sudo` thì đăng nhập cũng qua `sudo`.
- **`--build` vẫn dùng được** — build tại chỗ, cần khi image phải chứa CA nội bộ ([`docker/certs/`](../docker/certs/README.md)) hoặc chạy code chưa release.
- **Image nền** `ghcr.io/naut1402/agent-workflow-base` (gói hệ thống, Node, Claude / Cursor CLI, rtk) build lại mỗi tuần. Release dùng lại image nền nên chỉ thêm phần app và thư viện.
- **Chạy một container cho mỗi thư mục dữ liệu** — lịch automation và hàng đợi job nằm trong tiến trình dashboard; hai container dùng chung volume sẽ chạy trùng việc.

---

## Biến môi trường

| Biến | Bắt buộc? | Dùng cho | Khi không set |
|------|-----------|----------|---------------|
| `ANTHROPIC_API_KEY` | Tuỳ chọn | Sinh bản nháp agent từ mô tả (`/api/custom-agents/generate`) | Fallback heuristic |
| `DASHBOARD_SECRET_KEY` | Bắt buộc cho vault | Mã hoá `secret-vault.json` (`secretVault.ts`) — credential kiểu "dán secret trực tiếp" (`stored:`) và "Connect via browser"/OAuth (`oauth:`) trong `ConnectionDialog.vue` | 2 luồng đó fail rõ ràng; CLI và secretRef `env:` / `file:` không bị ảnh hưởng |
| `DEVTEAM_MCP_MODE` | Tuỳ chọn | Mode vận hành của MCP server — `readonly` hoặc `full` | Mặc định `readonly` (chỉ tool đọc). Giá trị lạ → cảnh báo ra `stderr` rồi lùi về `readonly`. Chi tiết: [`docs/mcp/server.md`](mcp/server.md) §3 |
| `DEVTEAM_MCP_HTTP_TOKEN` | Tuỳ chọn | Bearer token (≥ 32 ký tự) mở MCP qua HTTP ở `/mcp` | `/mcp` tắt (404). Chi tiết: [`docs/mcp/server.md`](mcp/server.md) §2.4 |
| `DEVTEAM_MCP_HTTP_MODE` | Tuỳ chọn | Mode của MCP qua HTTP — `readonly`, `full` hoặc `operator` | Mặc định `readonly` |
| `DASHBOARD_IMAGE` | Tuỳ chọn | Image để chạy; `install.sh --release=x.y.z` tự ghi | Build tại chỗ, `dev-team-dashboard:local` |
| `DASHBOARD_PLUGINS_MODE` | Tuỳ chọn | Nơi chứa plugin Claude Code: `host` (thư mục của host, chỉ đọc) hoặc `managed` (volume `dashboard-home`, cài và sửa được từ mode Plugins) | Mặc định `host`. Giá trị lạ → cảnh báo rồi dùng `host`. Chi tiết: [`docs/plugins/README.md`](plugins/README.md) §4 |
| `RTK_VERSION` | Tuỳ chọn | Pin phiên bản rtk lúc **build image** (`docker/`) | Lấy release mới nhất lúc build |
| `RTK_REFRESH` | Tuỳ chọn | Phá cache layer cài rtk — truyền từ dòng lệnh lúc build, không đặt trong `.env` | Trống; Docker tái dùng layer cũ |
| `RTK_HOOK_ENABLED` | Tuỳ chọn | Bật/tắt hook nén output của rtk trong container | Mặc định `1` (bật) |
| `RTK_TELEMETRY_DISABLED` | Tuỳ chọn | Chặn cứng telemetry của rtk | Mặc định `1` (chặn) |
