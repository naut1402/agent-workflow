# MCP — tài liệu chủ đề
← [`../README.md`](../README.md) (Danh mục tài liệu)

Repo này dính tới MCP theo **hai vai ngược chiều nhau**. Phân biệt trước, rồi mới đọc tiếp.

---

## Hai vai, đừng nhầm

| Vai | Nghĩa | Nơi cấu hình | Đọc |
|---|---|---|---|
| **Server (inbound)** | Dashboard **làm** MCP server; Claude Code gọi vào qua stdio hoặc HTTP | Chạy `bun run mcp`, khai ở `mcpServers` của client (§Quickstart) | [`server.md`](server.md) |
| **Client (outbound)** | Dashboard **gọi** MCP server khác (playwright, serena…) | Tab **MCP** của Runner Config | [`client.md`](client.md) |

Tách ngay đầu trang vì đây là chỗ người đọc hay đi nhầm nhánh. Hai vai không dùng chung một dòng code nào — `mcp/` là vai server, `src/features/mcp/` là vai client.

---

## Chọn đường đọc

| Tôi muốn… | Đọc |
|---|---|
| Cho Claude Code đọc task / artifact / knowledge của dashboard | [`server.md`](server.md) §2 — Chạy và khai báo ở client |
| Cho agent ở máy khác giao việc cho dashboard | [`server.md`](server.md) §2.4 — Streamable HTTP |
| Gọi một tool cụ thể, cần biết field và ràng buộc | [`server.md`](server.md) §4 — Tham chiếu từng tool |
| Hiểu vì sao client không thấy mã lỗi ở `structuredContent` | [`server.md`](server.md) §5 — Hợp đồng kết quả (envelope) |
| Khai một MCP server ngoài cho job của runner | [`client.md`](client.md) |

---

## Quickstart — vai server

1. Chạy server (stdio, 🚫 không cần HTTP server của dashboard chạy):

   ```bash
   bun run mcp
   ```

2. Khai vào `mcpServers` của client:

   ```json
   {
     "mcpServers": {
       "dev-team-dashboard": {
         "command": "bun",
         "args": ["run", "mcp"],
         "cwd": "/duong/dan/toi/agent-workflow",
         "env": { "DEVTEAM_MCP_MODE": "full" }
       }
     }
   }
   ```

3. Mặc định là mode `readonly` — **tool ghi chỉ xuất hiện khi đặt `DEVTEAM_MCP_MODE=full`**. Chạy pipeline agent mà quên bật thì `create_qa` không tồn tại; chi tiết triệu chứng ở [`server.md`](server.md) §2.3. Riêng job điều phối không cần khai gì: dashboard tự gắn entry MCP của chính nó kèm `--mode=full`.

---

## Mode vận hành

| Mode | Tool được đăng ký |
|---|---|
| `readonly` (mặc định) | 20 tool đọc — `list_projects` · `get_project` · `get_knowledge_bundle` · `list_tasks` · `get_task_state` · `get_task_context` · `list_artifacts` · `read_artifact` · `get_job` · `get_job_log` · `get_job_proposal` · `list_jobs` · `list_runners` · `list_automations` · `list_automation_runs` · `list_automation_event_types` · `list_pipeline_profiles` · `list_agents` · `list_knowledge` · `get_usage_stats` |
| `full` | 20 tool trên + 4 tool ghi — `add_project` · `create_qa` · `remove_project` · `orchestrator_decide` |
| `operator` | 24 tool trên + 15 tool thao tác — `create_task` · `run_task_step` · `send_task_feedback` · `resolve_task_gate` · `write_artifact` · `cancel_job` · `review_job_proposal` · `create_automation` · `update_automation` · `toggle_automation` · `run_automation` · `delete_automation` · `save_knowledge` · `save_pipeline_profile` · `save_agent` |

Mode **lọc ở khâu đăng ký**, không phải lúc gọi: tool ngoài quyền **biến khỏi `tools/list`** chứ không hiện ra rồi bị từ chối. Thứ tự ưu tiên và cách xử lý giá trị sai ở [`server.md`](server.md) §3.

---

## Danh mục file

| File | Nội dung |
|---|---|
| [`server.md`](server.md) | Vai inbound: bảng 39 tool, cách chạy và khai `mcpServers`, mode vận hành, tham chiếu field / output / mã lỗi / annotations từng tool, hợp đồng envelope, ví dụ, giới hạn |
| [`client.md`](client.md) | Vai outbound: store `mcp-servers.json`, 3 transport, chốt endpoint, masking secret, 4 route API, cách runner tiêu thụ |
