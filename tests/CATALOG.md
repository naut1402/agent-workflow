# Danh mục suite test

Bảng **sinh tự động** — đừng sửa tay:

```bash
bun run test:scope --catalog > tests/CATALOG.md
```

- **Runner** — theo `tests/runners.json` (khoá `bunTest`); phần còn lại là vitest.
- **Vùng source phủ** — lấy từ import **trực tiếp** của test trong suite: nó nói
  suite đó *của* module nào, không phải toàn bộ closure.
- **Suite không có mặt trong bảng** = vùng đó chưa ai test. `bun run test:scope`
  chọn ra 0 file **không** phải "đã xanh".

Quy ước: [`docs/agent-rules/testing.md`](../docs/agent-rules/testing.md) §3–§4.

| Suite | Runner | Vùng source phủ | Số file | Lệnh chạy |
|---|---|---|---|---|
