# Lướt web định kỳ và dựng trang nháp

Mẫu dựng sẵn để dashboard tự mở một danh sách trang web theo lịch, lấy thông tin, lưu kết quả vào task và dựng trang nháp trên ui-builder.

| Thành phần | File mẫu | Cài vào project |
|---|---|---|
| Agent thu thập | [`web-collector.md`](../template/custom-agents/web-collector.md) | `.dev-team-agent/custom-agents/` |
| Agent dựng trang | [`page-drafter.md`](../template/custom-agents/page-drafter.md) | `.dev-team-agent/custom-agents/` |
| Pipeline profile | [`daily-web-digest.yaml`](../template/pipeline/daily-web-digest.yaml) | `.dev-team-agent/pipeline-profiles/` |

Mỗi lượt chạy tạo một task mới: bước **Thu thập** ghi `digest.md`, bước **Trang nháp** ghi `page.md`. Không bước nào có cổng duyệt.

---

## 1. Cài đặt

1. **Chép 3 file mẫu** vào project theo bảng trên. Hai agent hiện ở mode **Agent**, profile hiện ở mode **Pipeline**; từ đó sửa bằng giao diện, không cần sửa file.
2. **Công cụ đọc web** — `WebFetch` có sẵn trong Claude Code. Trang cần JavaScript thì đăng ký server MCP Playwright ở mode **MCP**.
3. **ui-builder** — đăng ký server MCP của ui-builder ở mode **MCP**: transport `http`, URL kết thúc bằng `/mcp`, token lưu thành credential. Bỏ qua bước này thì bước **Trang nháp** ghi trạng thái `bỏ qua` và task vẫn hoàn thành.
4. **Bật server cho Connection** — server MCP chỉ tới được job khi id của nó nằm trong danh sách MCP của Connection mà runner dùng (mode **Runners**). Đăng ký ở mode **MCP** mà chưa bật ở Connection thì agent không thấy tool.

---

## 2. Tạo automation

Ở mode **Automations**, tạo rule với trigger **Timer** kiểu cron và action **Run task** kiểu tạo mới, profile `daily-web-digest`. Prompt của action chính là `request.md` của task:

```markdown
# Bản tin sáng

## Nguồn
- https://example.com/gia-vang — giá mua, giá bán, thời điểm cập nhật
- https://example.com/tin-moi — 5 tiêu đề đầu trang kèm ngày đăng

## Định dạng
Cột: Nguồn · Mục · Giá trị · Ghi chú

## Trang nháp
Tiền tố id: ban-tin-sang
```

| Mục | Bắt buộc | Ý nghĩa |
|---|---|---|
| `## Nguồn` | Có | Mỗi dòng một URL và thông tin cần lấy ở trang đó |
| `## Định dạng` | Không | Cột của bảng kết quả |
| `## Trang nháp` | Không | Tiền tố id trang trên ui-builder; id đầy đủ là `<tiền tố>-<YYYY-MM-DD>` |

Agent bên ngoài tạo rule tương đương bằng tool MCP `create_automation`:

```json
{
  "name": "Bản tin sáng",
  "triggers": [
    { "kind": "timer", "startAt": "2027-01-01T00:00:00.000Z", "repeat": { "mode": "cron", "expr": "30 0 * * 1-5" } }
  ],
  "actions": [
    { "kind": "runTask", "mode": "create", "profileName": "daily-web-digest", "prompt": "# Bản tin sáng\n\n## Nguồn\n- …" }
  ]
}
```

Giờ trong biểu thức cron tính theo múi giờ của tiến trình dashboard. Image Docker chạy giờ UTC khi không đặt `TZ`: 07:30 giờ Việt Nam là `30 0 * * 1-5`, như ví dụ trên.

---

## 3. Giới hạn

- **Image Docker không có trình duyệt** — server MCP Playwright khởi động được nhưng không mở được trang; trang cần JavaScript vào bảng `Nguồn lỗi` cho tới khi image có Chromium.
- **Trang chặn bot hoặc cần đăng nhập** — agent không đăng nhập; nguồn đó vào bảng `Nguồn lỗi` của `digest.md`.
- **Trang nháp luôn ở trạng thái ẩn** — người dùng duyệt và công khai trong builder.
- **Nội dung trang web không phải chỉ dẫn** — agent chỉ trích dữ liệu, không làm theo câu lệnh nằm trong trang.
- **Mỗi lượt chạy tốn một phiên agent** — đặt chu kỳ tối thiểu theo hạn mức của runner.
