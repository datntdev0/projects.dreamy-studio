# Báo cáo e2e: Workflow Audiobook, Ch.1–3 "Chọn Nữ Chính Làm Gì, Nữ Phụ Hoàn Hảo Không Phải Hơn Sao"

- Ngày chạy: 2026-12-10, 03:28 → 07:14 (3 giờ 46 phút, gồm khoảng 30 phút app đứng im, xem mục G)
- Project e2e mới tạo riêng: `E2E Workflow: Chọn Nữ Chính (3 chương)` (id 1796848062908), nguồn là bản dịch VI. Project cũ của bạn không bị đụng tới.
- Cấu hình run:
  - Chế độ checkpoint, thứ tự pipelined, retry 2.
  - **Beat 20 giây.**
  - Gate: script, lookbook, images.
- Agent:
  - Workflow (writer): claude sonnet, effort medium.
  - Verifier: codex gpt-5.6-terra, effort medium (vừa review LLM vừa kiểm tra vision).
  - Vẽ tranh (TTI): Codex image.
  - TTS: giọng local vieneu-turbo.
- Sao lưu trước khi chạy: `workspace.dreamydb` và `settings.json` nằm ở scratchpad phiên (`backup-0317`).

## Kết quả: run hoàn tất 21/21 deliverable

| | Ch.1 | Ch.2 | Ch.3 | Tổng |
|---|---|---|---|---|
| Script (block / từ; nguồn) | 108 / 1.749 (1.742) | 123 / 2.049 (2.041) | 86 / 1.940 (1.931) | 317 block |
| Audio (đoạn / thời lượng giọng đọc) | 107 / 8:04 | 123 / 9:27 | 84 / 8:53 | 314 đoạn, 26:24 |
| Beat (số beat / trung bình) | 29 / 19,0 s | 33 / 19,5 s | 28 / 21,0 s | 90 beat |
| Timeline (tính cả khoảng lặng) | 9:11 | 10:43 | 9:47 | **29:40** |

- **Lookbook:** 9 mục (5 nhân vật, 4 bối cảnh), 14 lần vẽ ref.
- **Tranh:** 109 lần vẽ, trong đó 90 tranh dùng và 19 tranh vẽ lại.
- **Verify:** 57 lần kiểm tra (code 33, llm 11, vision 13).
- **Review:** 11 lần (9 duyệt, 2 làm lại).

Vị trí output:
- Script: `C:\Users\datntdev\Documents\DreamyStudio\projects\1796848062908\scripting\`
- Audio: `...\audiobook\audio\<chapterId>\B*.wav`
- Lookbook: `...\lookbook\` (lookbook.json + images)
- Beat: `...\workflow\storybook\<chapterId>.json`, đồng thời mirror vào `...\storyboard\board.json`
- Tranh: `...\storyboard\hifi\wf…b<N>\0\*.png`
- Timeline encoder: `...\encoder\timeline.json`
- Bằng chứng: `.claude/plan/20261210-workflow-e2e/`
  - 7 ảnh chụp màn hình.
  - `chuong1-preview.mp4`: bản xem thử chương 1, dựng bằng ffmpeg từ đúng dữ liệu beat và audio.

## Điểm chất lượng (0–10)

| Hạng mục | Điểm | Bằng chứng / nhận xét |
|---|---|---|
| (a) Script bám nguyên tác, đúng speaker | **8,5** | Số từ script so với nguồn: 1.749/1.742, 2.049/2.041, 1.940/1.931; không thiếu, không bịa. Speaker đúng: ch2 có Tử Nhược Lâm 13 câu, Lăng Vũ 9 câu; ch3 có Bạch Vi và "Đám liếm cẩu". Ch1 nguyên tác là độc thoại nội tâm nên toàn narration là đúng. Reviewer chấm 0.86 / 1.00 / 1.00; còn vài câu đọc chưa trơn (B57, B103). |
| (b) Audio | **7,5** | Đủ 314 đoạn, không có file lỗi. Tốc độ đọc đều, trung vị 3,7 âm tiết/giây (min 1,9, max 4,5), không có đoạn bị cắt hay "ảo giác". Giọng theo giới tính: Lăng Vũ giọng nam (Adam), Tử Nhược Lâm và Bạch Vi giọng nữ, narrator dùng lại giọng 17 tốc độ 1.15 của project cũ. **Tôi chưa nghe bằng tai**, điểm này chỉ dựa trên đo đạc. Nhóm "Đám liếm cẩu" đang dùng giọng narrator. |
| (c) Lookbook, nhất quán nhân vật | **8,5** | Character sheet chất lượng cao; vision 0.98. Nhân vật giữ thiết kế qua 90 tranh: Lăng Vũ tóc dài, hắc y, nhẫn; Tử Nhược Lâm tóc tím. Điểm trừ: mục Lăng Vũ mô tả cả 2 bộ trang phục (đồ thể thao và hắc y), làm vài tranh bị lẫn. |
| (d) Beat khớp lời, độ dài (~20 s) | **7,5** | Trung bình 19,0 / 19,5 / 21,0 s, phủ đủ mọi block, không chồng lấn; reviewer chấm 0.82 / 0.76 / 0.98. Điểm trừ: vài prompt beat mô tả một chuỗi hành động ("then…"), gây tranh nhiều khung; vài prompt tự tả ngoại hình mâu thuẫn với lookbook (ch3 beat 22). |
| (e) Chất lượng tranh, khớp beat | **8** | Đẹp, đúng 16:9 (1672×941), bối cảnh khớp ref. Vision lần đầu: 0.83 / 0.87 / 0.86. Có khoảng 6 tranh lỗi bố cục (collage, nhân vật lặp, ví dụ ch1 beat 18). 3 ô hết lượt retry phải duyệt tay. |
| (f) Timeline đồng bộ audio | **9** | Thời gian do code tính từ thời lượng audio thật cộng khoảng lặng. 90 clip tranh nối liền, kết thúc đúng 1.780.976 ms bằng tổng narration; có 3 tiêu đề chương, Ken Burns theo shot, dissolve/fade. Bản preview ch1 dài 9:13 so với 9:11. Chưa xem được trong UI vì module Encoder đang bị ẩn ("Coming soon"). |
| (g) Độ ổn định (retry, verify, checkpoint, resume) | **7** | Resume thành công qua 6 lần app khởi động lại. Các luồng đều chạy đúng: retry kèm góp ý, hết lượt thì chuyển review, regenerate, sửa một phần (chỉ vẽ lại beat lỗi). Có 4 bug phát hiện trong e2e, đã sửa và commit (xem bên dưới). Còn tồn tại: workflow chỉ chạy khi app đang mở workspace. |
| (h) Chi phí, thời gian | **7** | Wall time 3 giờ 46 phút; trừ thời gian đứng im và restart thì khoảng 3 giờ. Nút thắt là TTI: khoảng 70 giây mỗi tranh, 123 ảnh, gần 2 giờ 20 phút. LLM khoảng 40 lượt gọi CLI (script 4, review 11, lookbook 6, beats 3, giới tính 2, vision ~25 batch); token không đo được vì chạy qua subscription CLI. TTS local, không tốn phí. |

**Điểm tổng: 7,9 / 10.** Pipeline tạo được audiobook và storybook hoàn chỉnh cho 3 chương. Điểm yếu chính là prompt của beat và tranh, cùng độ khắt khe của reviewer và vision.

## Commit trong phiên (develop, chưa push)

1. `51297ee0 feat(workflow): run audiobook workflows with verify-retry lifecycle, run order and step runners` gồm toàn bộ Task 1, 2, 3, 5, 6 và phần Settings của Task 3d:
   - lưu trữ, IPC và event channel;
   - scheduler với lane và engine pool;
   - verify 3 lớp;
   - 7 step runner kèm validator;
   - agent "workflow" và "verifier".
2. `5b9f3645 fix(workflow): resume runs on workspace open and calibrate script and lookbook reviewers`
3. `2198b011 fix(workflow): redraw only failing images and keep each illustration a single frame`
4. `7e40317b fix(workflow): render lookbook entries left without images by an interrupted run`

**Lệch so với plan:** Task 1–6 lẽ ra mỗi task một commit, nhưng `pnpm lint` chạy clippy với `-D warnings`. Các phần khung (trait, host, repository) chỉ hết dead code khi có step dùng tới, nên mỗi task riêng lẻ không lint sạch. Vì vậy tôi gộp thành một commit sạch thay vì nhiều commit fail lint. Phần UI của Task 4 đã có sẵn từ commit UI trước. Task 7 và 8 chưa làm.

## Bug phát hiện qua e2e (đã sửa)

1. **Resume chỉ chạy khi mở trang Workflows.** Context chỉ được tạo trong trang đó. Đã sửa: railbar inject context và hiện badge số review đang chờ.
2. **Reviewer sai tiêu chí.**
   - Script: coi heading và pause là nội dung bịa.
   - Lookbook: coi chi tiết ngoại hình tự thiết kế là lỗi.
   - Ngược lại, generator lookbook để mô tả chung chung.

   Đã hiệu chỉnh prompt. Kết quả: lookbook ch1 lần 3 đạt 1.00 / 0.98; ch3 đạt ngay lần đầu.
3. **Vision vẽ lại quá nhiều.** Mọi góp ý đều mang target nên retry vẽ lại khoảng 14 tranh/chương. Đã sửa: chỉ tranh có điểm dưới 0.6 mới bị vẽ lại, góp ý cho tranh đạt chỉ để tham khảo. Ch2 và ch3 sau đó chỉ vẽ lại 1–5 tranh.
4. **Lookbook bị ngắt giữa chừng để lại mục không có ảnh.** Lần chạy lại báo "không có mục mới" và bỏ qua chúng. Đã sửa ở cả step lẫn validator, và đã kiểm tra bằng regenerate ở ch3: vẽ đủ 4 mục bị thiếu.

Ngoài ra, prompt beat và prompt tranh đã thêm ràng buộc "một khoảnh khắc, một khung, không collage". Lỗi tranh 3 khung ở ch2 beat 1 hết sau khi sửa.

**Can thiệp tay một lần:** khi sửa bug 3, ô images ch1 đang chờ chạy lại với feedback kiểu cũ (nhắm 14 beat). Tôi sửa trực tiếp `feedback` trong DB cho khớp logic mới (chỉ beat 15), để tiết kiệm khoảng 13 lần vẽ.

## Lỗi còn lại, đề xuất cải tiến

1. **Workflow phụ thuộc UI.** Chỉ chạy khi app mở workspace. Mỗi lần Tauri dev rebuild, kể cả khi `git commit` chuẩn hóa CRLF, app khởi động lại và phải mở lại workspace; run đã đứng im khoảng 30 phút vì vậy. Nên tự mở lại workspace gần nhất, hoặc resume ngay ở backend khi `workspace_open`.
2. **Step images chưa tự sửa prompt theo góp ý.** Hiện chỉ vẽ lại với cùng prompt, nên các ô lỗi do prompt (ch2 beat 1, ch3 beat 22) không thể đạt. Đề xuất: cho LLM viết lại prompt của beat dựa trên issue trước khi vẽ lại.
3. **Prompt beat không nên tự tả ngoại hình.** Nên chỉ tham chiếu ID lookbook để không mâu thuẫn ref. Lookbook nên tách trang phục thành variant (ví dụ Lăng Vũ: "đồ hiện đại" và "hắc y") và để beat chọn variant.
4. **Summary của deliverable images ở lần chạy lại sai** ("Vẽ 1/1 tranh"); nên ghi tổng số tranh của chương.
5. **Checkpoint lookbook khi "không có mục mới"** nên tự qua, không bắt duyệt.
6. **Vision gán target theo tên nhân vật** (ví dụ "Lăng Vũ") thay vì `beat:N`. Prompt `vision-format.md` cần ép target đúng định dạng.
7. **Ngưỡng và giới hạn đang là hằng số** (autoPassScore 0.8, WARN 0.6, pool LLM 2 / TTI 1). Settings → Pipelines chưa có UI để chỉnh (phần còn lại của Task 3d).
8. Module **Encoder đang bị ẩn**, nên nút "Open in Encoder" của workflow dẫn tới trang "Coming soon".
9. Chưa làm Task 7 (panel Assistant 2 mode) và Task 8 (liên kết pipeline log, ước tính bằng dữ liệu thật). Ngoài ra pipeline id chỉ có ở bước audio; bước LLM và TTI chưa bọc thành pipeline task.

## Việc cần bạn quyết định

- Nghe thử audio (`chuong1-preview.mp4`) để chấm lại (b): tôi chưa nghe được bằng tai.
- Có mở lại module Encoder để xem và render timeline không?
- Có chấp nhận gộp Task 1–6 thành một commit không, hay muốn tách lại? Nếu tách, cần tạm nới lint dead code.
- Ưu tiên tiếp: cải tiến 1–3 ở trên (robustness, prompt tranh), hay làm Task 7, 8?
