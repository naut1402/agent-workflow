# Danh mục tài liệu

Tài liệu dành cho **người đọc**: hiểu hệ thống, chạy dự án, tra cứu quy ước hiển thị và dữ liệu.

Giới thiệu sản phẩm và hướng dẫn chạy nhanh: [`../README.md`](../README.md).

---

## Kiến trúc & vận hành

- **[`architecture/`](architecture/README.md)** — kiến trúc theo mô hình **C4**, 4 cấp trừu tượng thô → mịn (Context, Container, Component, Code). Tài liệu tra cứu chi tiết (sơ đồ IoC, i18n, quy ước UI) nằm trong cấp tương ứng — xem danh mục.

## Dữ liệu & sự kiện

- **[`architecture/events/`](architecture/events/README.md)** — mục lục domain event theo mode: type, nơi emit, payload, kèm state/flow chart. Dùng khi đọc tab **Logs › Events**, viết subscriber, hoặc thêm emit mới.

## Tích hợp

- **[`automations/webhook.md`](automations/webhook.md)** — cho hệ thống ngoài (script, cron, CI, agent khác) kích hoạt automation rule qua HTTP: endpoint, secret, mã lỗi, biến `trigger.body`.
- **[`mcp/`](mcp/README.md)** — tài liệu MCP hai vai: dashboard **làm** MCP server (`bun run mcp` — 11 tool, mode `readonly`/`full`) và dashboard **gọi** MCP server khác (tab MCP của Runner Config). Dùng khi khai `mcpServers` cho Claude Code, hoặc khi cần field/ràng buộc/mã lỗi của một tool cụ thể.

- **[`plugins/`](plugins/README.md)** — quản lý marketplace và plugin Claude Code từ dashboard: thao tác, API, chế độ `host` / `managed` khi chạy Docker.

## Giao diện

- **[`agent-rules/coding-guideline.md`](agent-rules/coding-guideline.md)** — quy ước viết code; §6 là message/locale, kèm cấu trúc file và cách gọi `t()`.
- **[`agent-rules/writing-guideline.md`](agent-rules/writing-guideline.md)** — trình bày markdown và tham chiếu một chiều giữa tài liệu; áp cho mọi markdown viết ra.
- **[`agent-rules/ui-design-guideline.md`](agent-rules/ui-design-guideline.md)** — nút bấm (§1) và chiến lược tràn nội dung (§2): nguyên tắc kèm class chuẩn.

## Quy ước

- **[`agent-rules/`](agent-rules/)** — quy ước theo chủ đề: nguyên tắc kèm chi tiết class/file của chính chủ đề đó, không tham chiếu checklist. Checklist agent thực thi (theo giai đoạn pipeline) nằm ở [`../AGENTS.md`](../AGENTS.md) §4.

## Mẫu dùng lại

- **[`template/pipeline/`](template/pipeline/)** — pipeline mặc định, override theo task, cấu hình orchestrator từ xa, profile dựng sẵn.
- **[`template/agents/`](template/agents/)** — bộ agent template cho từng bước của pipeline.
- **[`template/custom-agents/`](template/custom-agents/)** — agent tuỳ biến dựng sẵn, chép vào `.dev-team-agent/custom-agents/` của project.
- **[`automations/daily-web-digest.md`](automations/daily-web-digest.md)** — mẫu lướt web định kỳ: lấy thông tin, lưu kết quả, dựng trang nháp trên ui-builder.

## Vận hành & triển khai

- **[`docker.md`](docker.md)** — biến môi trường bắt buộc/tuỳ chọn khi chạy bằng Docker, kể cả nhóm `RTK_*`.
- **[`../docker/`](../docker/)** — Docker Compose, Dockerfile, `install.sh` và [`.env.example`](../docker/.env.example).

---

## Quy ước phát hành

- **Branch phát hành theo dòng version** — `dev/x.y.z/main` (vd `dev/1.1.2/main`).
- **Branch task gắn version** — `dev/x.y.z/{taskID}_{task-slug}`, cắt từ `dev/x.y.z/main`; task không gắn version dùng `<type>/<TASK>/<slug>` cắt từ `main`.
- **Không commit thẳng `main`** — mọi thay đổi đi qua pull request.
- **PR promote `dev/x.y.z/main` → `main`** dùng template `.github/PULL_REQUEST_TEMPLATE/release.md` — release note hướng người dùng, so với version đã release trước đó; chỉ giữ section có nội dung thật, riêng `## PR đã merge` ở cuối body luôn có.
