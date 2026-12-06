<!--
SPDX-FileCopyrightText: 2026 DX-Lab Project Hub contributors
SPDX-License-Identifier: Apache-2.0
-->

# Changelog

Định dạng theo [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/), đánh số phiên bản theo [SemVer](https://semver.org/lang/vi/).

## [Unreleased]

## [2.8.0] - 2026-12-06

### Added
- `seed.js` nạp thêm quy trình sửa chữa, 3 cảm biến có tọa độ (một cái đang vượt ngưỡng nên tự mở hồ sơ sửa chữa) và một hóa đơn đính kèm, để Bản đồ cảm biến, Tài liệu và Hỏi đáp không trống trong buổi trình diễn. Tất cả đi qua API như người dùng thật.
- Hỏi đáp tài liệu có 3 câu hỏi mẫu bấm được, khớp dữ liệu mẫu.
- Trang đăng nhập Keycloak có theme `infra/keycloak/themes/dxlab` (kế thừa keycloak.v2): màu và ô "DX" giống web, tiếng Việt mặc định (Keycloak không có sẵn bản dịch tiếng Việt), kể cả trang thiết lập và nhập mã OTP. Realm bật đa ngôn ngữ `vi`, `en`; máy đã chạy từ trước chọn theme theo hướng dẫn ở docs/VAN_HANH.md.
- Trang "Dữ liệu của tổ chức" (`/du-lieu`, giám đốc): tải toàn bộ hồ sơ và nhật ký ra CSV/JSON, tải từng quy trình dạng BPMN 2.0 và JSON, nút "Kiểm chứng" tính lại chuỗi băm của kho lạnh (`/archive/verify`) và nhật ký kiểm toán (`/audit/verify`) rồi báo bằng lời, và bảng phả hệ dữ liệu (`/lineage`).
- `GET /apps/<mã>/bpmn`: BPMN 2.0 kèm sơ đồ (`withDiagram` trong `compile.js`, các nút xếp một hàng, nhánh từ chối đi xuống) để mở bằng bpmn.io hay Camunda Modeler; bản triển khai cho Flowable giữ nguyên không có sơ đồ. Trang Quy trình có nút "Tải BPMN 2.0" và "Tải JSON".
- Soạn quy trình có "Nhập từ tệp JSON" (cùng khuôn với `library/` và tệp tải về); tệp hỏng báo ngay dưới nút, trùng mã thì thành bản sao.

### Changed
- Tệp JSON tải về không còn ký tự BOM ở đầu (chuẩn JSON không cho phép, và `JSON.parse` của Node báo lỗi khi đọc); CSV vẫn có BOM để Excel đọc đúng tiếng Việt.
- Khóa tài khoản ở trang Người dùng của tổ chức phải gõ lại đúng tên đăng nhập của người bị khóa (như xóa kho trên GitHub); máy chủ cũng kiểm tra lại (`confirm` trong thân `POST /orgs/users/<id>/disable`). Giám đốc nay tự khóa được mình sau cảnh báo, có cảnh báo riêng khi là giám đốc duy nhất còn hoạt động, rồi bị đăng xuất; giám đốc khác mở lại. Ca ORG-15 sửa theo.
- Điểm H (hồ sơ không chờ quá 48 giờ) và "Gợi ý cải tiến quy trình" tính cả hồ sơ chưa xong đang chờ ở bước hiện tại; trước đây chỉ tính bước đã ký nên có thể ghi 100% trong khi hồ sơ đang chờ nhiều ngày.
- Hỏi đáp tài liệu hỏi máy chủ trước (`GET /ask` trả `{ enabled }`, kiểm Meilisearch còn chạy); tìm kiếm chưa bật thì báo bằng lời thường thay vì để người dùng gõ câu hỏi rồi mới thấy lỗi. Thông báo lỗi 503 không còn lộ tên tệp cấu hình; chi tiết bật profile chỉ hiện cho giám đốc.
- Lỗi cần người dùng sửa (thêm người dùng, gửi hồ sơ, đính kèm tệp, gửi đề xuất, xuất bản quy trình, duyệt hoặc từ chối) hiện ngay dưới nút liên quan và không tự biến mất; từ chối lỗi thì giữ hộp thoại và lý do đã gõ.
- Một cách ghi ngày giờ cho mọi trang: ngày luôn dạng 20/11/2026 (kể cả ô ngày trong biểu mẫu), nhãn quá hạn ở Bàn làm việc ghi "Quá 5,1 ngày" thay vì "Quá 123 giờ".
- Trang Tài liệu khi trống có lối "Gửi hồ sơ có đính kèm"; chân thanh bên hiện đủ tên người và tên tổ chức thay vì cắt "An Nguy…"; câu giới thiệu trang Người dùng của tổ chức bỏ lặp chữ "tổ chức".
- Bàn làm việc: bỏ khung chào và 3 ô số (trùng với câu tóm tắt); với người duyệt, mục đầu ghi luôn số việc ("2 hồ sơ chờ bạn"). Hồ sơ đã xong trong "Hồ sơ bạn đã gửi" có dấu đỏ nhỏ *ĐÃ DUYỆT* thay cho nhãn màu xanh.
- Tiêu đề mục viết thường, đậm vừa, thay cho chữ in hoa giãn cách; biểu tượng loại hồ sơ không còn ô nền màu, trang Tài liệu bỏ biểu tượng lặp ở mỗi dòng. Chữ có chân chỉ còn cho thứ là giấy tờ (tên hồ sơ, chữ ký); tiêu đề trang Người dùng của tổ chức dùng kiểu chung. Nút nhờ AI dùng biểu tượng bút thay cho ngôi sao lấp lánh.
- Số liệu: "Đang chờ lâu nhất lúc này" lên ngay sau tổng quan, trước mức trưởng thành H-P-D-I; xu hướng 4 tuần chưa đủ dữ liệu thì chỉ còn một dòng chữ.
- Trợ lý AI: một bảng chung cho mọi bước duyệt thay cho một khối mỗi quy trình, có cột tiến độ lên nấc sau cho giám đốc; nút nâng, hạ nấc có nhãn đọc màn hình ghi rõ bước và quy trình.
- Quy trình: danh sách quy trình luôn hiện bên trái (điện thoại: hàng vuốt ngang) thay cho ô chọn; ô góp ý chỉ mở khi bấm "Góp ý hoặc báo lỗi". Nhãn phiên bản dùng màu trung tính (vàng chỉ dành cho việc đang chờ); sửa vài lớp CSS không tồn tại (`page-hint`, `chip`, `text-slate-400`).
- Điện thoại: thanh dưới chỉ còn 4 mục hằng ngày (Bàn làm việc, Gửi hồ sơ, Bảng công việc, Cá nhân) và mục "Thêm" chứa phần còn lại cùng nút đổi ngôn ngữ; nhân viên thấy khối "Gửi hồ sơ mới" ở đầu Bàn làm việc.
- Giao diện tối giản theo lối Linear, Ramp: nền xám nhạt, thẻ trắng viền mảnh 1px bóng rất nhẹ, nút và ô nhập cao 40px bo 8px, nút chính màu than, điểm nhấn indigo trầm thay cho xanh dương, nhãn trạng thái nền nhạt chữ đậm có chấm màu; chữ hệ thống của Apple trên iPhone, Mac (máy khác dùng Be Vietnam Pro). Thanh bên nền xám nhạt, mục đang mở là nền xám đậm hơn và chữ đậm thay cho cả khối tô xanh. Bàn làm việc: mỗi hồ sơ chờ duyệt là một thẻ có trường chính chữ lớn (`keyField` trong `lib.js`) và nút Duyệt, Từ chối gọn ở chân thẻ (lớp `btn-sm`). Số liệu: tổng quan là 3 thẻ số, thanh phân loại tách khúc. Chữ có chân chỉ còn cho chữ ký và con dấu; tên hồ sơ dùng kiểu tiêu đề chung.
- Trang đăng nhập Keycloak làm lại theo phong cách tối giản có khí quyển: cả màn hình dùng một nền xám ngà #f4f4f5 (chế độ sáng ban ngày), dải sóng lụa trừu tượng xanh ngọc nhạt và xám slate (`img/auth-bg.svg`) chạy phía sau toàn trang, hai lớp gradient làm mép ảnh tan vào nền. Ở giữa là một khối kính lớn chia hai ngăn (rộng 920px, cao tối thiểu 520px, bo 16px, nền trắng 80%, làm mờ 40px, viền zinc-200, bóng đổ nhẹ), ngoài khối không còn gì khác. Ngăn trái: logo vuông "DX" cùng chữ "DX-Lab" và nút chọn ngôn ngữ dạng chữ cùng một hàng, tiêu đề "Đăng nhập" ngay dưới, hai ô nhập trắng 44px bo 10px không có chữ gợi ý (đang gõ viền đen than và vòng mờ) và nút đen than. Ngăn phải căn trái, ngăn cách bằng đường kẻ mảnh: nhãn "DX-OS OPEN-CORE" kèm chấm emerald, đồ họa ba quỹ đạo elip mảnh xám slate có nút và tâm xanh ngọc (`img/dx-os-core.svg`, cắt lệch ở mép phải), thanh chỉ mục "H • P • D • I" và dòng "Hệ điều hành Chuyển đổi số Doanh nghiệp". Điện thoại một cột, không có ngăn phải. Lớp kính và ngăn phải nằm ở `::before`/`::after` vì `backdrop-filter` trên chính khối làm các phần tử fixed lệch theo; `main` và `main-header` của Keycloak được cho `display: contents` để nút ngôn ngữ vào cùng hàng với logo. Chữ lỗi và cảnh báo dùng đỏ và hổ phách đậm cho đủ tương phản. Trang dùng font Be Vietnam Pro như web (`resources/fonts`, OFL-1.1). Chỉ đổi CSS, hai ảnh SVG và một khóa dịch (`loginAccountTitle`), không chép đè template của Keycloak. Bỏ sơ đồ H-P-D-I, lưới ô vuông, cổng SSO và script `scripts/minh-hoa-dang-nhap.py` của bản trước. Cạnh nút ngôn ngữ có nút Sáng / Tối 32×32 (bo lg, viền mảnh, nền trong như nút ngôn ngữ, không chữ hay chú thích): icon Mặt trời khi sáng, Mặt trăng khi tối, bấm là icon xoay 90° và thu phóng trong 300ms. Màn hình mới mở rộng thành hình tròn (`clip-path`) từ tâm nút trong 400ms (`cubic-bezier(0.22, 1, 0.36, 1)`) nhờ View Transitions, không viền, bóng hay bộ lọc (nút và ô nhập không còn transition màu, và mọi transition tắt trong lúc chuyển để ảnh chụp không bắt màu giữa chừng); trình duyệt cũ hoặc người chọn giảm chuyển động thì đổi ngay. Chế độ tối (Obsidian #0b0d11) giữ nguyên bố cục, có ảnh nền và đồ họa quỹ đạo riêng (`img/auth-bg-dark.svg`, `img/dx-os-core-dark.svg`); lựa chọn lưu ở `localStorage` khóa `theme` (`light` hoặc `dark`) của địa chỉ Keycloak, script nằm ở `resources/js/dxlab.js`.
- Khung ứng dụng của web làm lại theo cùng ngôn ngữ thiết kế với trang đăng nhập: thanh bên 240px thu gọn được (nhớ ở trình duyệt) chỉ có logo DX-OS và các mục nhóm theo bốn trụ H, P, D, I (mục cao 34px, bo lg, icon nét mảnh 16px, mục đang chọn nền xám nhạt kèm vạch emerald), thanh trên 52px nền kính mờ gồm đường dẫn của trang, nút Sáng / Tối, nút ngôn ngữ và avatar mở ra tên, vai trò, tổ chức và nút đăng xuất. Web có thêm chế độ Tối (Obsidian) bằng cách đổi bộ biến màu của Tailwind theo `data-theme` trên `<html>`, lưu ở `localStorage` khóa `theme`, áp từ `public/theme.js` trước khi vẽ để không nháy; nút chuyển dùng chung kiểu Mặt trời / Mặt trăng và quét tròn 400ms (`ThemeToggle.vue`). Theo luật Zero-Annotation đã bỏ lời chào, ngày và câu tóm tắt ở Bàn làm việc, mọi dòng mô tả dưới tiêu đề trang, mọi placeholder của ô nhập và các tooltip trên nút; tiêu đề trang nay `text-xl`. Mô tả của chính quy trình (do trưởng phòng nhập) ở trang gửi hồ sơ vẫn hiện vì là dữ liệu.
- Bàn làm việc làm lại theo ba tầng kiểu Ramp: dải ba chỉ số (Chờ xử lý, Đã phê duyệt trong tháng, Quá hạn / Cần chú ý, tính trên mọi hồ sơ vai trò được xem), hàng nút tạo nhanh chỉ có tên từng loại hồ sơ đã xuất bản (thay cột "Gửi hồ sơ mới" kèm câu giải thích luồng duyệt), rồi danh sách mỗi hồ sơ một hàng: người gửi và loại hồ sơ, giá trị chính, nhãn trạng thái phẳng (Đã duyệt xanh lục, Đang chờ duyệt hổ phách, Quá hạn hoặc Đã từ chối đỏ hồng) kèm thời gian chờ, nút Duyệt và Từ chối. Bỏ con dấu xoay nghiêng ở trang này (con dấu vẫn còn ở trang chi tiết hồ sơ). Thanh trên có ô Tìm kiếm ⌘K hoặc Ctrl+K: nhảy tới màn hình hoặc mở biểu mẫu loại hồ sơ.
- Bàn làm việc làm lại lần nữa theo mẫu Ramp và Dashboard tối: bỏ hàng nút tạo hồ sơ; ba chỉ số nằm thẳng trên nền, chỉ ngăn với phần dưới bằng một đường kẻ mảnh; bên dưới là hai cột 68/32: bên trái danh sách phẳng "Cần phê duyệt" và "Hồ sơ của bạn" (avatar 28px, trạng thái là chữ màu như "Quá hạn 4 ngày", giá trị căn phải thẳng cột, nút Duyệt viền mảnh, Từ chối gom vào nút ×, hộp lý do giữ nguyên), bên phải lưới "Tạo nhanh" 2 cột (biểu tượng nét mảnh và tên ngắn). `DecisionBar` có thêm thuộc tính `compact`. Nền sáng nay là `#fcfcfa`, đường kẻ `#e4e4e7` (tối: trắng 7%); thẻ và nút phụ bỏ bóng.
- Bàn làm việc tinh chỉnh trục căn lề: ba chỉ số vào ba thẻ có biểu tượng nét mảnh ở góc phải (đồng hồ cát, dấu tích, chấm than); danh sách gom vào một khung thẻ với bốn cột thẳng hàng (người gửi và loại hồ sơ, giá trị và thời gian căn phải, nhãn trạng thái nền mờ, Duyệt và ×); lưới Tạo nhanh thêm ô "Gửi hồ sơ khác" (tới `/gui`) để đủ 3 hàng × 2 cột, ô thu gọn.
- Phân tầng màu bề mặt: nền Sáng `#f5f5f4` (xám ngà ấm), thanh bên `#faf9f6`, thẻ trắng viền `#e7e5e4` và bóng rất nhẹ; nền Tối `#090a0f`, thanh bên `#0e1016`, thẻ `#14171f` viền trắng 10% kèm vệt sáng viền trên. Nút Duyệt ở Bàn làm việc dùng emerald (đặc ở Sáng, nền mờ viền mảnh ở Tối); nhãn Quá hạn, Đang chờ duyệt, Đã duyệt nền rất nhạt có viền mảnh, bớt đỏ gắt; thẻ "Chờ xử lý" có vạch dọc emerald.
- Bàn làm việc thiết kế lại theo lối Relatio và Nova: bỏ ba thẻ chỉ số và lưới Tạo nhanh; đầu trang là tiêu đề, dải chỉ số ngang (Chờ xử lý • Đã duyệt • Quá hạn) kèm thanh tiến độ, rồi một thanh công cụ (chế độ xem Danh sách / Bảng trạng thái, ô tìm, Lọc, Sắp xếp, nút "+ Tạo hồ sơ" mở danh sách các loại hồ sơ, thành phần mới `Menu.vue`). Danh sách là bảng toàn chiều rộng có hàng tiêu đề cột, mỗi loại hồ sơ một nhãn pastel; "Quá hạn N ngày" chỉ là chữ rose nhỏ. Bảng trạng thái chia ba cột Chờ duyệt, Đang xử lý, Đã hoàn tất. Nền Sáng `#f4f5f7`, thanh bên trắng; nền Tối `#0c0e12`, thanh bên `#111318`, thẻ `#161920`. Thay phần màu của mục "Phân tầng màu bề mặt" ở trên.
- Bàn làm việc làm lại lần nữa theo ràng buộc bố cục: lưới hai cột (`xl:grid-cols-[1fr_320px]`). Cột trái có tiêu đề cùng nút "Tạo hồ sơ" trên một hàng, hai tab "Cần phê duyệt (n)" và "Hồ sơ của tôi (n)" tách riêng, ô tìm, "Lọc" theo loại hồ sơ, nút đổi Danh sách / Bảng trạng thái; danh sách là các thẻ mảnh xếp dọc (không còn bảng trải dài), mỗi thẻ có avatar, tiêu đề, người gửi và giá trị, chữ quá hạn không khung, một nút Duyệt và nút × mờ; bảng trạng thái không khung quanh cột. Cột phải có khối "Tiến độ xử lý" (vòng tiến độ emerald và 3 chỉ số) và "Hoạt động gần đây". Bỏ nhãn pastel, sắp xếp và thanh tiến độ ngang của lần trước. Nền Sáng `#f5f6f8`, nền Tối `#0b0d11`, thẻ Tối `#13161c`; lớp `.card` mới.
- Bàn làm việc dựng lại thành ba tầng kiểu Pickolab: bốn thẻ chỉ số (Chờ xử lý, Đã duyệt, Quá hạn, Hồ sơ của tôi) có mũi tên ↗; biểu đồ cột "Tổng quan xử lý" đếm lượt xử lý theo từng ngày T2 đến CN của tuần này (thay vòng tròn 0%) cạnh "Hoạt động gần đây"; rồi hai tab, ô tìm, Lọc, nút "Tạo hồ sơ" và danh sách thẻ mảnh. Mục đang chọn của thanh bên đổi sang nền xám nhạt kèm vạch dọc 3px đen (Tối: trắng). Chữ của web đổi sang Inter (thêm `@fontsource/inter`), chữ quá hạn dịu hơn. Trang đăng nhập Keycloak vẫn dùng Be Vietnam Pro.
- Thanh bên đổi sang cây phân cấp H · Con người, P · Quy trình, D · Dữ liệu, I · Trí tuệ luôn mở sẵn (không đóng mở): chấm vuông màu từng trụ, trang con nối bằng đường kẻ dọc, mục gọn hơn (13px). Mục đang chọn có nền xanh ngọc nhạt (Tối: trắng 9%) và vạch dọc 3px emerald, thay cho vạch đen đợt trước.

### Fixed
- Sao lưu (`backup`) có thể ra tệp `dxlab.sql.gz` rỗng mà mã băm vẫn hợp lệ khi đúng lúc đó có quy trình được xuất bản: bridge xóa rồi tạo lại view `bi.app_<mã>` nên `pg_dump` báo "could not open relation with OID", và script không bắt lỗi trong đường ống. Nay view được thay tại chỗ (`CREATE OR REPLACE`, chỉ xóa rồi tạo khi đổi cột) và `backup-loop.sh` bật `pipefail`. Ca OPS-BACKUP đỏ trên CI vì lỗi này.

## [2.7.2] - 2026-12-06

### Fixed
- Ảnh `dxlab-web` đóng gói hai phông OFL-1.1 (Be Vietnam Pro, Noto Serif) nhưng nhãn OCI ghi cả ảnh là Apache-2.0 và không kèm văn bản giấy phép phông. Nay nhãn là `Apache-2.0 AND OFL-1.1` và giấy phép của hai phông nằm trong ảnh ở `/usr/share/licenses/`.

## [2.7.1] - 2026-12-06

Bản vá cho 2.7.0: CI của `main` đỏ ở bước kho dữ liệu (LAKE-02, LAKE-03) và các lỗi tìm ra khi chạy đủ kiểm thử trên máy yếu.

### Fixed
- Kiểm thử kho dữ liệu (`tests/lakehouse.test.js`) chạy `cold-sql.sh`, ghi tệp vào S3 và tìm tệp Parquet bằng `execFileSync`; lần đầu dựng ảnh DuckDB mất vài phút nên vòng sự kiện bị chặn, APISIX đóng kết nối keep-alive đang rảnh sau 60 giây và mutation kế tiếp hỏng với "other side closed" (LAKE-02, kéo theo LAKE-03). Nay mọi lệnh chạy container trong tệp đều chạy bất đồng bộ.
- Tìm kiếm: một tệp đọc chữ chậm (OCR vài phút trên máy yếu) giữ lại mọi tệp đã đọc xong trong cùng lần nạp chỉ mục, vì kết quả chỉ được đẩy vào Meilisearch ở cuối lần nạp (I-SEARCH-06). Nay phần đã đọc được đẩy vào chỉ mục trước khi gửi một tệp sang trạm đọc chữ.
- Trạm đọc chữ và trạm HSM luôn báo không khỏe trên máy thiếu bộ nhớ: lệnh kiểm sức khỏe khởi động Python, có lúc quá 3 giây. Nay kiểm bằng `wget` của busybox.
- Kiểm thử đơn vị SSE của workflow-bridge treo cả bộ kiểm thử khi máy bận: ca chờ cố định 100 ms, khẳng định hỏng thì máy chủ không được đóng. Nay chờ tới khi kết nối được dọn (tối đa 5 giây) và luôn đóng máy chủ.
- Tải tệp lên: lưu vào S3 lỗi thì dòng `attachment` vừa ghi được gỡ nhưng không kiểm kết quả, gỡ hỏng thì dòng trỏ vào tệp không tồn tại nằm lại lặng lẽ. Nay gỡ không được thì ghi lỗi kèm mã dòng và khóa tệp; người dùng vẫn nhận 502.
- Tải tệp lên trả 500 trên máy còn ít đĩa trống (khoảng 22 GB): SeaweedFS tự tính số volume theo đĩa trống, mỗi bucket chiếm 7, nên từ khi có bucket `dxlab-anchor` bucket `dxlab` hết chỗ ghi. Nay đặt `-volume.max=100` (volume không cấp trước dung lượng).
- Kiểm thử AI I-03 bỏ qua mọi lỗi của `generateApp`, nên lỗi mã thật hiện là "bỏ qua" thay vì "hỏng". Nay chỉ bỏ qua khi AI chưa được cấu hình hoặc vẫn bị giới hạn tần suất (mã 429); I-02 khớp đúng mã 429.
- Kiểm thử OPC UA in stack trace ECONNREFUSED khi dò cổng đang khởi động lại (OPC-04) dù ca vẫn đúng. Nay lệnh dò giữ stderr, hỏng thì vẫn ném lỗi cho ca xử lý.

## [2.7.0] - 2026-12-05

Bản vá bảo mật cho 2.6.0, các lỗi tìm ra khi chạy toàn bộ kiểm thử trên Docker, và hai thành phần tùy chọn của Z-07, Z-09: khóa ký số trong HSM, thiết bị nói OPC UA. Nâng cấp từ 2.5.0 hay 2.6.0: `docs/VAN_HANH.md`, mục "Nâng cấp từ 2.5.0 lên 2.7.0".

### Added
- Thu hồi chứng thư người ký: giám đốc gọi `POST /pki/revoke` (mọi chứng thư của người đó trong tổ chức, kèm lý do theo RFC 5280); `GET /pki/crl` trả CRL X.509 v2 do CA của tổ chức ký (có cRLNumber, authorityKeyIdentifier, ký trong HSM nếu khóa CA ở đó). Chữ ký làm sau lúc thu hồi bị báo không hợp lệ, chữ ký trước đó vẫn hợp lệ; lần ký sau người đó được cấp chứng thư mới. Bảng `pki_revocation` chỉ thêm. Ca PKI-08 kiểm CRL bằng OpenSSL.
- Z-07 khóa ký số trong HSM: profile `hsm` chạy trạm `infra/hsm` (SoftHSM2 2.7.0 qua PKCS#11, python-pkcs11 0.10.1): khóa ECDSA P-256 của CA từng tổ chức, của người ký và khóa neo chuỗi băm được sinh trong token với `CKA_SENSITIVE`, `CKA_EXTRACTABLE = false`; bridge (`hsm.js`) chỉ gửi dữ liệu cần ký và nhận chữ ký, CSDL chỉ giữ nhãn `hsm:<nhãn>`. Trạm chỉ có lệnh sinh khóa, ký, đọc khóa công khai; đòi `HSM_TOKEN`, nằm trên mạng nội bộ `hsmnet`, không công bố cổng. Bật bằng `HSM_URL`, `HSM_TOKEN`, `HSM_PIN`, `HSM_SO_PIN`. Khóa phần mềm có sẵn tự chuyển sang HSM ở lần ký sau (dòng mới `...#1`, dòng cũ giữ nguyên); chữ ký cũ vẫn kiểm đúng với CA cũ (CA cũ và mới cùng tên nên chọn CA bằng cách kiểm chữ ký của chứng thư, không chỉ so tên); mốc neo ghi sau lúc thay khóa mà ký bằng khóa neo cũ bị từ chối. `backup.sh`, `restore.sh` lưu và trả token HSM. Ca HSM-01 đến HSM-04, OPS-RESTORE với `HSM_OPTIONAL=1`, kiểm thử đơn vị `hsm.test.js`; CI chạy thêm bước HSM.
- Z-09 OPC UA: profile `opcua` chạy cổng `services/opcua-gateway` (node-opcua 2.189.0, MIT), máy khách OPC UA nối PLC/SCADA, theo dõi các nút khai trong `OPCUA_MAP` và chuyển số đo thành `POST /telemetry/<mã>` kèm token thiết bị, nên kiểm token, mở hồ sơ sửa chữa và thông báo giống HTTP, MQTT. Chỉ kênh `SignAndEncrypt` (mặc định Basic256Sha256), không lùi về `None`; chỉ tin chứng thư máy chủ đã đặt sẵn; tên và mật khẩu OPC UA tùy chọn; `applicationUri` cố định để chứng thư đã lưu vẫn khớp khi tạo lại container. Bridge sập thì giữ số đo trong bộ nhớ và gửi bù; nút khai sai chỉ làm hỏng nút đó. Profile `opcua-sim` là nhà máy giả lập để chạy thử. Ca OPC-01 đến OPC-04 (`tests/opcua.test.js`), kiểm thử đơn vị `gateway.test.js` với máy chủ OPC UA thật trong tiến trình; CI chạy cả hai.

### Security
- workflow-bridge kiểm chữ ký, hạn dùng, `iss` và `azp` của token Keycloak ở mọi yêu cầu (RS256, JWKS), trước đây chỉ giải mã. Token tự viết gọi thẳng cổng bridge trong mạng Docker nay bị 401. Biến mới: `JWT_EXTRA_ISSUERS` (trống), `JWT_ALLOWED_CLIENTS` (`dxlab-app,dxlab-cli`); bridge nhận thêm `KEYCLOAK_PUBLIC_URL`. Ca BAUTH-01, BAUTH-02.
- WebSocket `/ws`: đóng kết nối mã 4401 khi token hết hạn; đếm cả kết nối đang chờ xác thực; giới hạn theo IP (`WS_MAX_CLIENTS=500`, `WS_MAX_PER_IP=20`, `WS_TRUSTED_PROXIES=172.16.0.0/12`). APISIX giới hạn `/ws` theo `remote_addr`, không theo `X-Forwarded-For` do người gọi đặt.
- MQTT: tên người dùng phải là mã cảm biến, mật khẩu là token thiết bị, kiểm ngay lúc CONNECT bằng tuyến mới `POST /telemetry/<mã>/auth`; thiết bị chỉ gửi được vào `telemetry/<mã của mình>`; keepalive 0 hoặc quá `MQTT_KEEPALIVE_MAX` (300) bị từ chối; tối đa `MQTT_MAX_PER_IP` (20) kết nối mỗi IP.
- Chữ ký số: `PKI_MASTER_KEY` bắt buộc và phải khác `HASURA_ADMIN_SECRET` (bridge không khởi động nếu trống hoặc trùng; mẫu `change-me-pki-key`); `PKI_MASTER_KEY_PREVIOUS` để đọc khóa đã mã hóa bằng khóa cũ (bảng `pki_key` cấm UPDATE nên dòng cũ giữ nguyên). Chứng thư người ký còn dưới 30 ngày tự cấp lại, giữ bản cũ. `GET /pki/ca` chỉ đọc chứng thư, chưa có CA thì 404 (không tự tạo CA, không giải mã khóa riêng).
- Mốc neo `audit_log` làm lại: ký bằng khóa neo riêng (CA `anchor`), mỗi mốc một đối tượng trong bucket riêng (`ANCHOR_S3_BUCKET=dxlab-anchor`, kho riêng qua `ANCHOR_S3_URL`, `ANCHOR_S3_ACCESS_KEY`, `ANCHOR_S3_SECRET_KEY`), có bản sao ở stream NATS `DX_ANCHOR` (cấm xóa, cấm dọn) và bảng `chain_anchor` (chỉ thêm). Mốc nối băm với mốc trước; `GET /audit/verify` kiểm chữ ký, chuỗi mốc và so chéo các nơi cất. Chu kỳ neo `ANCHOR_INTERVAL_S=60` (0 là tắt); `AUDIT_ANCHOR_MINUTES` và `audit-anchor/latest.json` bị bỏ. Sự cố giữ tới khi giám đốc tổ chức `default` xác nhận bằng `POST /audit/anchor?ack=1`; `POST /audit/anchor` chỉ giám đốc `default`; giám đốc tổ chức khác chỉ nhận `{ok, rows, anchored_at}`. Ca AUDIT-05, AUDIT-07 đến AUDIT-10.
- `audit_log`: chuỗi băm và khóa tư vấn theo từng tổ chức (cột `chain`; dòng cũ là `legacy`, vẫn kiểm được), hai tổ chức ghi song song không chờ nhau.
- APISIX: `/auth/*` chỉ chuyển `/auth/realms/*`, `/auth/resources/*`, `/auth/js/*`; chặn `/auth/admin*`, `/auth/metrics*`, `/auth/health*`. Caddy (profile `tls`) chặn `/admin`, `/metrics`, `/health` của Keycloak. Cổng Keycloak chỉ mở trên `127.0.0.1` (`KEYCLOAK_BIND`, `KEYCLOAK_PORT=8081`), Prometheus chỉ `127.0.0.1:9092`. Ca T1-HL-01b đến T1-HL-01d, T1-GW-13.
- Vector không còn gắn `docker.sock`: đọc nhật ký qua `tecnativa/docker-socket-proxy` v0.5.0 (chỉ GET `containers`, `events`; POST tắt) trên mạng nội bộ `logsnet`. Ca HARDEN-01 đến HARDEN-04.
- NATS tài khoản `reader` thu về mức tối thiểu: chỉ tạo consumer, đọc tin, ack trên stream `DX`; bỏ `STREAM.MSG.GET` và xóa consumer; hộp thư trả lời riêng `_INBOX_reader.>`. Cổng giám sát 8222 chỉ lắng nghe trong container. Ca HARDEN-05 đến HARDEN-10.
- GitOps: đặt `GITOPS_ALLOWED_SIGNERS` thì chỉ triển khai commit có chữ ký SSH của khóa trong tệp đó (đọc cả từ `.env` của kho); để trống là không kiểm chữ ký và mỗi vòng có cảnh báo. Khóa vòng bằng `flock`, tự nhả khi tiến trình bị kill. Ca SIGN-01 đến SIGN-06, LOCK-01 đến LOCK-03.
- Che thông tin cá nhân (PII) thêm: số điện thoại mọi cách nhóm, CCCD có gạch, và CMND, hộ chiếu, BHXH, ngày sinh khi có nhãn đi kèm; `maskMessages` che cả nội dung dạng mảng. Vẫn chưa nhận họ tên và địa chỉ.
- NGSI-LD: chặn thêm IPv6 Teredo `2001::/32` và NAT64 `64:ff9b:1::/48` khi gửi thông báo.
- Ghim đủ ba số phiên bản cho mọi image (postgres 16.16-alpine3.24, keycloak 26.0.8, alpine 3.24.4, nginx 1.30.8-alpine, text-embeddings-inference cpu-1.9.4, caddy 2.11.7 cho ảnh Coraza, python 3.12.13-alpine3.24). Ca T1-GW-14. CI quét CVE image bằng Trivy (`aquasecurity/trivy-action` v0.36.0, chỉ báo cáo, không chặn); không còn đẩy thẻ `latest` lên ghcr.
- `.env.example` không còn đặt `ngsi-sink`: `NGSI_NOTIFY_ALLOW` và `NGSI_NOTIFY_PRIVATE` để trống (CI tự đặt khi chạy kiểm thử).
- Trạm HSM, trạm đọc chữ và ảnh DuckDB chuyển từ nền Debian (`python:3.12.13-slim`, còn hàng chục đến hàng trăm lỗ hổng HIGH chưa có bản vá của Debian) sang `python:3.12.13-alpine3.24` (poppler, Tesseract kèm dữ liệu tiếng Việt và tiếng Anh lấy từ gói Alpine); ảnh DuckDB nâng pyarrow 23.0.1, pg8000 1.31.5 để có bản vá, và DuckDB 1.3.2 (bản đầu tiên có phần mở rộng `httpfs` dựng cho musl, cài sẵn lúc dựng ảnh).
- Ảnh Caddy tự dựng (`infra/coraza`) dựng bằng Go 1.27.4, Caddy 2.11.7 và ghim các thư viện Go đã vá: go-jose v4 4.1.6, x/net, x/crypto 0.60.0, klauspost/compress 1.20.5, OpenTelemetry 1.47.0. Profile `tls` dùng chung ảnh này thay cho `caddy:2.8.4-alpine` (Trivy: 98 lỗ hổng HIGH). govulncheck: không còn lỗ hổng; Trivy còn một: go-jose v3 3.0.5 (CVE-2026-116587, thư viện ngừng phát triển, chưa có bản vá) do mô-đun CA nội bộ của Caddy kéo theo; govulncheck xác nhận mã có lỗi không nằm trong đường chạy.
- Image tự dựng (workflow-bridge, opcua, web, hsm) cài bản vá bảo mật của hệ điều hành lúc dựng (`apk upgrade`, `apt-get upgrade`); workflow-bridge và opcua bỏ npm, npx, corepack sau khi cài thư viện (npm đi kèm image node mang theo lỗ hổng của tar, cross-spawn, minimatch). Trivy: không còn lỗ hổng HIGH/CRITICAL đã có bản vá trong mọi image tự dựng.
- Thêm `SECURITY.md`: cách báo lỗ hổng, phiên bản được hỗ trợ, phạm vi.

### Changed
- Cổng Keycloak (8081) và Prometheus (9092) chỉ mở trên `127.0.0.1`. Triển khai nhiều máy: đặt `KEYCLOAK_BIND=0.0.0.0` và chặn bằng tường lửa, hoặc dùng profile `tls` (Caddy) cho đường vào từ ngoài.
- `PKI_MASTER_KEY` bắt buộc: nâng cấp từ bản cũ phải đặt khóa mới trong `.env` (xem `docs/VAN_HANH.md`).
- Thiết bị MQTT phải dùng tên người dùng bằng mã cảm biến (trước đây tên tùy ý).
- Mốc neo: bỏ `AUDIT_ANCHOR_MINUTES`, dùng `ANCHOR_*`.
- `workflow-bridge` thay thư viện `nats` 2.29.3 bằng `@nats-io/transport-node` và `@nats-io/jetstream` (Apache-2.0, nhóm thư viện mới của NATS.io); hành vi phát sự kiện không đổi. Số phiên bản và giấy phép ở `THIRD_PARTY.md`.
- Thêm mục "Giới hạn đã biết" ở `docs/KY_THUAT.md`, cập nhật `docs/VAN_HANH.md` và `docs/KIEM_THU.md` theo các thay đổi trên.
- `pki_key.key_enc` nhận thêm nhãn khóa HSM (`hsm:<nhãn>`), vẫn không bao giờ nhận khóa trần (`06-pki.sql` chạy lại được).
- Thời gian chờ mô hình AI đặt được bằng `AI_TIMEOUT_SECONDS` (mặc định 45, từ 5 đến 100; trước đây cố định 45 giây). Soạn quy trình giữ cả lần gọi đầu và lần tự sửa trong 100 giây để không quá hạn 110 giây của action Hasura. `docs/TRI_TUE.md` ghi số đo mô hình tại chỗ trên máy không GPU.
- PoF-5 kiểm cả thư viện của cổng OPC UA; hai gói không khai trường `license` (`dequeue`, `precond`) được kiểm bằng chính tệp giấy phép của gói.
- Kiểm thử gọi cổng API qua `gwFetch`: gặp 429 thì chờ hết cửa sổ giới hạn tần suất rồi gọi lại (các tệp chạy song song từ một IP).
- Mạng `hsmnet` khai báo ở `docker-compose.yml` để `docker compose up -d` chỉ với tệp lõi (`restore.sh`, `gitops.sh`) không tạo lại bridge thiếu đường tới HSM.

### Fixed
- `GET /audit/verify` trả `ok: true` khi chuỗi băm có dòng bị sửa mà các mốc neo vẫn khớp (kết quả kiểm mốc ghi đè kết quả kiểm chuỗi). Nay `ok` chỉ đúng khi cả hai đều đúng.
- Tạo thuê bao NGSI-LD lỗi vì `run_sql` của Hasura bị gọi với vai trò giám đốc (chỉ `admin` được chạy); nay gọi bằng quyền quản trị của bridge, người làm vẫn ghi đúng vào `audit_log`.
- Ảnh WAF không dựng được: coraza-caddy 2.6.2 cần Caddy 2.11.4 trở lên (ghim `caddy:2.11.7-builder`, `caddy:2.11.7-alpine`).
- Hai tổ chức xuất bản ứng dụng cùng lúc, hoặc xuất bản trong lúc `migrate.sh` áp `08-tenant.sql`, có thể lỗi `tuple concurrently updated` hay `deadlock detected` vì cùng sửa quyền của lược đồ `bi`. Nay hai nơi chờ nhau bằng khóa cố vấn `dxlab-bi-grant`.
- Xuất bản ứng dụng chậm dần theo số ứng dụng đã có: mỗi lần tạo view `bi.app_<mã>` qua `run_sql`, Hasura dựng lại toàn bộ schema cache (vài giây với 130 ứng dụng, lâu hơn khi máy bận). Các lần xuất bản xếp hàng quá 30 giây của sự kiện, bị gửi lại liên tục, Flowable báo trùng định nghĩa và PostgreSQL hết kết nối. View `bi` không do Hasura theo dõi nên nay bỏ bước kiểm metadata (`check_metadata_consistency: false`).
- Lần khởi động đầu trên máy yếu (Docker 4 GB, đang dựng image), Keycloak mất tới 9 phút và Flowable 4 phút nên bị đánh dấu hỏng; `docker compose up` bỏ cuộc, APISIX, Hasura, web không được bật. Nay hai dịch vụ có `start_period: 600s` (kiểm 5 giây một lần trong lúc chờ, máy nhanh vẫn khỏe ngay khi sẵn sàng).
- Tìm kiếm: tệp vừa tải lên có thể không bao giờ vào chỉ mục (tới khi khởi động lại workflow-bridge). Dòng tệp được ghi trước khi tệp vào kho S3; lần nạp chỉ mục rơi vào giữa hai bước thì gặp 404 và coi tệp là không đọc được vĩnh viễn. Nay đó là lỗi tạm thời, lần nạp sau đọc lại.
- `scripts/migrate.sh` trên hệ thống đang chạy có thể làm hỏng thao tác của người dùng: tệp áp lại DROP/CREATE TRIGGER khóa nhiều bảng nối nhau, gặp giao dịch khóa theo thứ tự khác thì PostgreSQL hủy một bên vì deadlock, và bên bị hủy có thể là người dùng (ví dụ giám đốc chấp nhận đề xuất quy trình). Nay phiên của migrate đặt `deadlock_timeout=20ms` nên chính nó bị hủy rồi áp lại tệp, và `lock_timeout=3s` để không chặn truy vấn của người dùng lâu; thử lại tối đa 10 lần.
- `scripts/migrate.sh` áp lại tệp khi PostgreSQL báo `deadlock detected` (tối đa 3 lần) thay vì dừng nâng cấp giữa chừng.
- Cổng API trả 502 tới vài phút sau khi workflow-bridge được tạo lại: APISIX giữ địa chỉ IP cũ của tên dịch vụ tới 600 giây. Nay phân giải lại sau 5 giây (`dns_resolver_valid`).
- `lake.py` ghi cột `data`, `events` có số thập phân (`Decimal`) bị lỗi; nay ghi đúng từng chữ số.
- `LAKE_DECIMAL_SCALE` được truyền vào dịch vụ `lakehouse`.
- Mốc neo: mô tả cách neo cũ (S3 `dxlab-cold/audit-anchor/`, `AUDIT_ANCHOR_MINUTES`) ở 2.6.0 đã được thay, xem mục Security.
- NGSI-LD: giới hạn thuê bao và giãn cách thông báo (`throttling`) không còn bị vượt khi nhiều yêu cầu song song; `%` sai trong đường dẫn trả 400 thay vì 500. Ca IOT-13, IOT-14.
- Iceberg (`lake.py`): số nguyên là `LongType`, số thập phân là `DecimalType(38, scale)` không sai số (`LAKE_DECIMAL_SCALE`, mặc định 4); số nguyên từ 2^53 trở lên giữ dạng chuỗi; mật khẩu PostgreSQL mã hóa phần trăm trong chuỗi kết nối; nạp tăng dần qua thuộc tính bảng `dxlab.loaded_mtime_ns`. Ca LAKE-10.
- `scripts/migrate.sh` chạy mỗi tệp SQL trong một giao dịch (`psql -1`, `ON_ERROR_STOP`): tệp hỏng giữa chừng không để lại thay đổi nửa vời. Tệp cần chạy ngoài giao dịch (ví dụ `CREATE INDEX CONCURRENTLY`) ghi dòng `-- migrate: no-transaction`. Ca HARDEN-11 đến HARDEN-14, UPG-02.
- `scripts/gitops.sh install-unit [tệp]` sinh tệp unit systemd theo thư mục kho và người dùng hiện tại, không phải sửa tay `WorkingDirectory`, `User` nữa; từ chối đường dẫn có khoảng trắng hay `%`. Ca UNIT-01 đến UNIT-04.
- Ca TRACE-02 kiểm `docker.sock` chỉ gắn cho proxy.
- `docs/VAN_HANH.md` ghi đúng thuật toán ký là ECDSA P-256 (trước ghi nhầm RSA-2048).

## [2.6.0] - 2026-12-04

### Added
- D-06 NGSI-LD ghi và thuê bao: `POST /ngsi-ld/v1/entities` tạo `Device` (giám đốc, trả token thiết bị một lần), `PATCH /ngsi-ld/v1/entities/{id}/attrs` ghi số đo đi chung đường với `/telemetry`, `POST/GET/DELETE /ngsi-ld/v1/subscriptions` gửi `Notification` khi số đo thỏa `q` (có `throttling`, trạng thái `timesSent`, `lastFailure`). Chống SSRF: máy nhận phải nằm trong `NGSI_NOTIFY_ALLOW`; lúc gửi, bridge phân giải DNS rồi chặn địa chỉ nội bộ, link-local, 169.254.169.254 (metadata đám mây), IPv6 nội bộ và kết nối đúng địa chỉ đã kiểm (chống DNS rebinding), trừ tên trong `NGSI_NOTIFY_PRIVATE`; không theo chuyển hướng, quá 5 giây thì hủy. Mỗi tổ chức tối đa `NGSI_MAX_SUBSCRIPTIONS` thuê bao (mặc định 50). Bảng mới `ngsi_subscription` (`infra/postgres/init/09-ngsi.sql`). Ca IOT-09 đến IOT-12. Tự viết trong bridge vì Orion-LD là AGPL-3.0.
- D-06 nền bản đồ tự chứa: ranh giới 34 tỉnh, thành sau sắp xếp đơn vị hành chính từ 01/7/2025 (Nghị quyết 202/2025/QH15, gộp đa giác 63 tỉnh cũ) và quần đảo Hoàng Sa, Trường Sa (`web/public/basemap-vn.json`, 48 KB, Natural Earth 1:10m v5.1.2, public domain), dựng lại bằng `scripts/basemap.mjs`; bản đồ cảm biến vẽ nền cùng phép chiếu với điểm và ghi tên khu vực. Không tải ô bản đồ hay mã từ bên ngoài.
- D-06 bảng Apache Iceberg của kho lạnh: `scripts/lake.sh sync|info|sql` nạp tệp JSONL vào bảng `cold.submission` (Parquet trong S3, danh mục trong PostgreSQL, phân vùng theo tổ chức); trường mới thêm cột và tăng phiên bản lược đồ; đọc lại ảnh chụp cũ; tệp hỏng hay trái kiểu bị bỏ qua có lý do. `expire` xóa ảnh chụp quá hạn `LAKE_SNAPSHOT_DAYS` (mặc định 30 ngày) và tệp không còn dùng; `compact` gộp tệp nhỏ; `forget <mã hồ sơ>` xóa hẳn một hồ sơ khỏi bảng và mọi ảnh chụp cũ theo Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15; lệnh ghi giữ khóa `pg_advisory_lock`. PyIceberg 0.10.0, PyArrow 21.0.0, SQLAlchemy 2.0.45, pg8000 1.31.2. Ca LAKE-02 đến LAKE-07.
- Z-11 nhật ký tập trung có mã truy vết: APISIX gắn `X-Request-Id` (plugin `request-id`) và ghi nhật ký truy cập JSON; mã do bên gọi gửi sai dạng thì cổng thay bằng UUID mới; workflow-bridge ghi nhật ký truy cập cùng mã (che PII, không ghi chuỗi truy vấn); profile `logs` chạy Vector 0.61.0 (MPL-2.0, che token Bearer, JWT, token Vault, cookie và PII) gửi vào VictoriaLogs 1.53.0 (Apache-2.0, chỉ mở trên 127.0.0.1). Đây là ghép nhật ký theo mã (log correlation), chưa phải truy vết phân tán OpenTelemetry. Ca TRACE-01 đến TRACE-05 (`tests/trace.test.js`).
- Z-11 truy vết phân tán OpenTelemetry: APISIX (plugin `opentelemetry`, mã ngẫu nhiên, lấy mẫu theo `OTEL_SAMPLER`, mặc định tắt) mở chuỗi truy vết và gửi `traceparent` W3C xuống; workflow-bridge (`trace.js`, OpenTelemetry JS SDK) nối tiếp với span cho yêu cầu, từng câu SQL và từng lần gọi Hasura, Flowable, SeaweedFS, rồi gửi OTLP/HTTP JSON; Jaeger 2.22.0 (Apache-2.0, profile `logs`, lưu Badger `TRACE_RETENTION` mặc định 7 ngày, giao diện chỉ 127.0.0.1:16686) bỏ chuỗi truy vấn và User-Agent trước khi lưu. Phản hồi mang `traceparent`, nhật ký truy cập của cổng và bridge mang `trace_id`. Ca TRACE-06 đến TRACE-08, kiểm thử đơn vị `trace.test.js` với máy nhận OTLP giả (kiểm span gửi thật bằng exporter OTLP/HTTP).
- Z-11 nhật ký thay đổi dữ liệu `audit_log` (`infra/postgres/init/11-audit.sql`): trigger trên 11 bảng còn sửa được ghi ai sửa (từ phiên Hasura), vai trò, cột nào đổi từ gì sang gì, `trace_id`; cột nhạy cảm (dữ liệu hồ sơ, tên người, nội dung tự do, khóa) chỉ ghi "đã đổi"; chỉ thêm và nối chuỗi băm SHA-256, `GET /audit/verify` chỉ ra dòng bị sửa lén. `GET /audit?table=&key=` xem lịch sử một dòng, Hasura cho giám đốc đọc `audit_log` của tổ chức mình. Ca AUDIT-01 đến AUDIT-04.
- Z-11 dòng đời một hồ sơ `GET /lineage/submission/{id}`: tạo, sửa, duyệt (có chữ ký số), phát NATS, xuống kho lạnh ở tệp nào (mã băm), nạp vào ảnh chụp Iceberg nào hay đã xóa theo yêu cầu, và các `trace_id`. `lake.sh` ghi bảng `lake_event` (chỉ thêm; `forget` chỉ lưu mã băm). Ca LINEAGE-01, LINEAGE-02, LAKE-08.
- Z-11 trục sự kiện streaming: profile `stream` chạy NATS 2.14.10 có JetStream (Apache-2.0); workflow-bridge phát mỗi dòng `submission_event` lên `dx.<tổ chức>.submission.<hành động>` theo mẫu outbox: đánh dấu từng sự kiện đã được ack trong `stream_published` (giao dịch commit trễ không bị bỏ sót), `Nats-Msg-Id` chống trùng trong cửa sổ 1 giờ, bên nghe bỏ trùng theo `event_id`, hợp đồng thuê để chỉ một bản bridge phát; máy khách là thư viện `nats` (Apache-2.0), không tự nối lại: vòng outbox kết nối lại ở vòng sau. NATS tắt thì việc duyệt vẫn chạy, tin được phát bù. Ca STREAM-01 đến STREAM-05, kiểm thử đơn vị `stream.test.js` (máy chủ giả đòi TLS: thiếu CA hay CA lạ thì không gửi mật khẩu).
- Z-09 WebSocket: kênh `/ws` đẩy cùng nhịp với SSE `/events` (không kèm dữ liệu, người nghe tải lại bằng GraphQL với quyền của mình). Trình duyệt không gửi được `Authorization` khi bắt tay nên tin đầu tiên là `{"token": ...}` trong 5 giây; workflow-bridge tự kiểm chữ ký RS256 bằng JWKS của realm `dxlab`, hạn dùng và realm (`ws.js`). Trang web mở `/ws` trên chính nguồn của nó (nginx chuyển tới cổng API, route `ws` có `enable_websocket`), nên không phải đổi CSP; hai lần không xác thực được thì lùi về SSE. Ca RT-01, RT-02 (`tests/realtime.test.js`), kiểm thử đơn vị `ws.test.js`, `web/src/live.test.js`.
- Z-09 MQTT: profile `mqtt` chạy cổng MQTT 3.1.1 (`services/workflow-bridge/mqtt.js`, cổng 1883, mặc định chỉ 127.0.0.1, `MQTT_BIND` để mở): thiết bị CONNECT với mật khẩu là token thiết bị, PUBLISH lên `telemetry/<mã cảm biến>`; mỗi tin được chuyển thành `POST /telemetry/<mã>` nên xác thực, kiểm dữ liệu, mở hồ sơ sửa chữa, thông báo thời gian thực và thuê bao NGSI-LD giống đường HTTP. QoS 0 và 1 (PUBACK sau khi đã ghi), giới hạn 600 tin mỗi phút mỗi kết nối; token sai, chủ đề lạ thì ngắt. Không cần broker riêng. Ca RT-03, kiểm thử đơn vị `mqtt.test.js`. Chưa có OPC UA, TLS cho MQTT.
- Z-10 bộ điều khiển GitOps (`scripts/gitops.sh`): mỗi vòng `apply` kéo nhánh theo dõi, kiểm cấu hình, triển khai, kiểm sức khỏe (`GITOPS_HEALTH`); hỏng thì tự hoàn tác về bản tốt gần nhất và chặn bản hỏng tới khi có commit mới; không có bản mới thì sửa lệch (dịch vụ bị dừng, bị đổi tay). Lệnh mới `status`, `rollout` (triển khai lần lượt các máy trong `GITOPS_HOSTS` qua ssh, dừng ở máy đầu tiên hỏng); `infra/gitops/dxlab-gitops.service` chạy `watch` thành dịch vụ hệ thống. Ca GITOPS-01 đến GITOPS-04 (`tests/gitops.test.js`, kho Git thật, Docker được thay bằng tệp ghi lệnh). Cho Docker Compose, không phải ArgoCD/Flux.

### Changed
- `tests/hpdi.test.js`: D-06, Z-09, Z-10 và Z-11 không còn là `todo`; bộ kiểm thử không còn ca `todo` nào.
- CORS của route NGSI-LD cho phép thêm `PATCH`, `DELETE`.
- APISIX chỉ nạp các plugin thật sự dùng (khai báo `plugins` trong `infra/apisix/config.yaml`), thêm `opentelemetry`.
- Lệnh quản trị của workflow-bridge dùng chung `adminHeaders()` (người làm luôn là `workflow-bridge`, kèm mã truy vết cho `audit_log`).
- `scripts/gitops.sh apply` nay áp migration (`scripts/migrate.sh` mới) và tạo lại dịch vụ gắn tệp cấu hình vừa đổi; chạy lại khi kho không đổi chỉ `up -d`. Hướng dẫn nâng cấp từ 2.5.0 ở `docs/VAN_HANH.md`.
- `workflow-bridge`, cổng `mqtt` và `nats-certs` chạy từ image dựng bằng `services/workflow-bridge/Dockerfile` thay vì gắn thẳng thư mục mã vào container: hệ thống không phụ thuộc thư mục mã khi chạy; đổi mã thì `docker compose up -d --build`.
- workflow-bridge dùng thư viện nguồn mở thay cho phần giao thức tự viết: `ws` và `jose` cho WebSocket và kiểm token, `aedes` cho cổng MQTT, `nats` cho trục sự kiện, `@peculiar/x509` cho chứng thư PKI và NATS, `aws4` cho chữ ký S3, `clamscan` cho quét mã độc, OpenTelemetry JS SDK cho truy vết (đều MIT hoặc Apache-2.0). Phụ thuộc ghim phiên bản trong `services/workflow-bridge/package.json` và `package-lock.json`, cài bằng `npm ci` trong Dockerfile và CI; `THIRD_PARTY.md` liệt kê từng gói và giấy phép. PoF-5.1, 5.3, 5.4, 5.5 kiểm cả thư viện của workflow-bridge (kể cả gói gián tiếp); `search-guard.test.js` chặn nhập gói chưa khai báo hay chưa ghim phiên bản.
- `scripts/gitops.sh` chạy từ bản sao của chính nó (apply đổi cả tệp này khi đang chạy) và đưa thư mục về đúng mã commit đã triển khai (detached HEAD) thay vì `merge --ff-only`.

### Fixed
- `audit_log`: xóa lén dòng cuối của chuỗi băm không bị `GET /audit/verify` phát hiện. Nay bridge neo đầu chuỗi (mã và băm dòng cuối) ra S3 `dxlab-cold/audit-anchor/` mỗi `AUDIT_ANCHOR_MINUTES` phút (mặc định 5) và khi giám đốc gọi `POST /audit/anchor`; verify báo dòng đã neo bị mất hay bị thay. Ca AUDIT-05.
- `audit_log` tin người làm do bridge tự khai bằng `SET LOCAL dx.actor` và tiêu đề `x-hasura-dx-role` (bridge nhân danh người bấm bằng khóa quản trị, Hasura không kiểm quyền). Nay bỏ hẳn: người làm chỉ lấy từ phiên Hasura; tạo cảm biến, tạo và hủy thuê bao NGSI-LD đi qua quyền `backend_only` của giám đốc trong Hasura (kiểm tổ chức, đặt chủ sở hữu); việc bridge tự làm tiếp ghi là `workflow-bridge`. Ca AUDIT-02 (sửa), AUDIT-06.
- NATS không mã hóa và dùng chung một token cho mọi bên: nay bắt buộc TLS (CA và chứng thư máy chủ tự sinh vào volume `natscerts` bằng `natscert.js`), tài khoản `bridge` chỉ phát được `dx.>` và tạo, cập nhật stream `DX`, tài khoản `reader` chỉ đọc, không phát hay xóa stream (`infra/nats/nats.conf`). Biến `NATS_TOKEN` thay bằng `NATS_BRIDGE_PASSWORD`, `NATS_READER_PASSWORD`. Ca STREAM-06.
- Máy đang chạy bản cũ nâng cấp bằng `gitops.sh apply` không nhận bảng SQL mới (PostgreSQL chỉ chạy tệp khởi tạo trên volume trống) và cổng API, Keycloak, bridge vẫn đọc tệp cấu hình cũ: nay tự áp `05-*.sql` trở đi và tạo lại các dịch vụ đó. Ca OPS-MIGRATE.
- `scripts/gitops.sh`: lỗi ở bước `check` hay triển khai bị bỏ qua khi gọi trong `if` (sh tắt `set -e` ở đó); nay mỗi bước trả lỗi rõ ràng.

## [2.5.0] - 2026-11-22

### Added
- AI-02 tìm ngữ nghĩa bằng Qdrant (cách khuyên dùng): profile `vector` mới gồm Qdrant 1.20.2 và dịch vụ nhúng Text Embeddings Inference 1.9 bản CPU (đều Apache-2.0) chạy bản int8 chính thức của `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` (Apache-2.0, chỉ cần CPU, tải một lần có kiểm sha256); Meilisearch chỉ còn lo từ khóa, `workflow-bridge` trộn hai bên theo điểm rồi kiểm quyền qua Hasura như cũ (`vector.js`, không thêm gói npm). Không dùng Ollama nên không tranh tài nguyên với mô hình ngôn ngữ; tiền tố (nếu mô hình cần) đặt qua biến môi trường. Tài liệu mới tải lên SeaweedFS tự được nhúng vào Qdrant và tìm được bằng câu diễn đạt khác sau chưa tới 10 giây; mỗi lần khởi động `workflow-bridge` dựng lại kho véc-tơ nên đổi mô hình chỉ cần khởi động lại. Đo 39 câu: 33/39 đúng hạng 1 (chỉ từ khóa 28/39), p95 210 ms khi 8 người cùng tìm câu mới, RAM dịch vụ nhúng 0,48 GB (cả phần ngữ nghĩa ~0,7 GB). Máy chủ mạnh có thể đổi sang `gte-multilingual-base` (39/39, RAM 1,56 GB) bằng biến môi trường. Dịch vụ nhúng hay Qdrant chết thì tìm kiếm lùi về từ khóa, không lỗi 503 khi đông người; phần véc-tơ được nạp bù khi dịch vụ sống lại.
- `eval-search.mjs` thêm chế độ `qua-bridge`: đo 39 câu qua đúng mã bridge (kể cả kiểm quyền) với Meilisearch hoặc Qdrant tùy biến môi trường; `bao-mat` chạy được với Qdrant.
- `scripts/eval-search.mjs`: bộ đo trước triển khai, chỉ cần một container Meilisearch: chất lượng (39 câu hỏi, 5 nhóm, kho 312 tài liệu có nhiễu), câu lạc đề, độ trễ p50/p95 khi 8 người tìm cùng lúc, thời gian khởi động lại, và chế độ `bao-mat` chạy đúng mã bridge để kiểm rò rỉ quyền, trường hợp xấu (tệp 100.000 ký tự, emoji, CSV, tiếng Anh, câu hỏi dài) và đầu vào xấu.
- `search-guard.test.js`: hàng rào kiến trúc và bảo mật chạy không cần Docker: bridge không dùng gói npm, Meilisearch là bản Community không mở cổng, kết quả và ngữ cảnh hỏi đáp chỉ gồm hồ sơ Hasura cho phép (kiểm bằng token người hỏi, với cả ba chế độ tìm), lùi về từ khóa khi mô hình chưa sẵn sàng.

### Changed
- Meilisearch nâng từ 1.11.3 lên 1.57.0 (bản Community, MIT); máy ít RAM có thể để nó tự nhúng bằng `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` (Apache-2.0) qua `SEARCH_EMBEDDER`, không thêm container. Mô hình lưu trong volume riêng `meilimodels`, xóa chỉ mục hay dựng lại container không phải tải lại. Đo trên kho 312 tài liệu với 39 câu hỏi tiếng Việt (diễn đạt khác chữ, tra mã số, không dấu, gõ sai, nằm sâu trong tệp dài): đúng hạng 1 từ 28/39 (chỉ từ khóa) lên 33/39; RAM khoảng 950 MB (xem `docs/TRI_TUE.md`). Nâng cấp cần xóa volume `meilidata` một lần (chỉ mục tự dựng lại từ Hasura).
- Tệp dài được chia đoạn khoảng 450 ký tự, chồng nhau; mỗi tệp chỉ trả về đoạn khớp nhất. Đoạn trích và ngữ cảnh RAG chính xác hơn; kiểm quyền qua Hasura giữ nguyên.

### Fixed
- Bật mô hình nhúng thì Meilisearch từ chối nạp mọi hồ sơ (mẫu nhúng dùng `{{doc.name}}` mà hồ sơ không có trường `name`): nay mọi tài liệu đều có `name`; thêm kiểm thử đối chiếu trường của mẫu với mọi loại tài liệu.
- Cắt đoạn trúng giữa emoji làm Meilisearch từ chối cả lô và bridge gửi lại mãi: không cắt đôi ký tự, thay nửa ký tự còn sót bằng U+FFFD.
- Tệp lớn (100.000 ký tự, hơn 220 đoạn) có thể nạp quá thời gian chờ rồi gửi lại từ đầu mãi: nạp theo lô 200 đoạn, lỗi giữa chừng chỉ gửi lại phần thiếu.
- Nạp tệp lớn khi bật mô hình làm Meilisearch vượt 1,2 GB RAM và bị tắt: giới hạn `MEILI_MAX_INDEXING_THREADS=2`, `MEILI_MAX_INDEXING_MEMORY=512 MiB` (đỉnh còn khoảng 920 MB).
- Giới hạn byte của mẫu nhúng nâng từ 1000 lên 2000: đoạn 450 ký tự tiếng Việt có dấu có thể vượt 1000 byte và mất phần cuối khi nhúng.
- Bật `SEARCH_EMBEDDER` mà mô hình chưa tải được (máy không ra mạng) không còn làm hỏng cả tìm kiếm: tự lùi về tìm từ khóa.
- Bỏ lệnh bật `vectorStore` thử nghiệm, Meilisearch mới đã bỏ cờ này và từ chối yêu cầu.
- Chờ Meilisearch nạp tối đa 5 phút thay vì 10 giây, để lần nhúng đầu tiên không bị coi là lỗi rồi gửi lại mãi.
- Dịch vụ nhúng chưa sẵn sàng lúc khởi động thì mỗi câu tìm gặp lỗi "Collection doesn't exist" và bridge quên hết tệp đã nạp (phải đọc, OCR lại toàn bộ): nay chỉ nạp lại khi kho véc-tơ đã dựng rồi mới mất, và tạm ngừng hỏi Qdrant 30 giây.
- ClamAV tạm giữ hai bản mẫu nhận dạng (~2 GB) khi tự cập nhật nên hết RAM trên máy Docker 4 GB có bật profile `vector`: nạp lại tuần tự (`ConcurrentDatabaseReload no`), đỉnh còn khoảng 950 MB; đổi lại tải tệp lên chờ quét khoảng nửa phút mỗi lần cập nhật.
- Kiểm thử tìm kiếm chờ đúng tệp cần tìm thay vì "có kết quả là xong", và chỉ cấm thấy hồ sơ ngoài quyền: tìm ngữ nghĩa luôn trả láng giềng gần nhất trong hồ sơ của chính người hỏi (đã đo, không đặt được ngưỡng điểm, xem `docs/TRI_TUE.md`).

## [2.4.0] - 2026-11-16

### Added
- AI điền form từ chứng từ: trên trang Gửi hồ sơ, bấm "AI điền từ chứng từ" cạnh tệp PDF hoặc ảnh; trạm extractor đọc chữ (pdftotext hoặc OCR), trợ lý AI gợi ý giá trị cho từng trường, ô do AI điền có nhãn nhắc kiểm tra. Đường mới `POST /fill?app=` không lưu tệp, không tạo hồ sơ; chữ gửi AI đã che số điện thoại, email, CCCD, số thẻ; cổng API giới hạn 10 lượt/phút. Kiểm thử đơn vị `fill.test.js`.
- Biểu đồ mạng nhện H-P-D-I và đường xu hướng 4 tuần trên trang Số liệu (SVG, không thư viện); khi chưa đủ lịch sử thì ghi rõ thay vì vẽ biểu đồ trống.

### Changed
- Giao diện ứng dụng theo kiểu phần mềm doanh nghiệp: nền phẳng, bỏ chuyển sắc và khung chào trang trí, chữ 14px, thẻ bo góc nhỏ không đổ bóng, trang rộng hơn; thanh bên một màu, mục điều hướng gom theo bốn không gian H, P, D, I.
- Bản đồ cảm biến viết lại: chiếu đúng tỉ lệ (hiệu chỉnh vĩ độ), lưới theo km, thanh tỉ lệ, hướng bắc, hàng số liệu tổng; cảm biến vượt ngưỡng là tam giác có quầng nhấp nháy (tôn trọng giảm chuyển động), danh sách bên cạnh làm nổi điểm tương ứng.
- Sơ đồ quy trình: nút rộng hơn, chữ to hơn, tên bước ít bị cắt.
- Tài liệu: thêm `/fill` vào bảng tuyến của `docs/KY_THUAT.md`; `docs/TRI_TUE.md` ghi rõ mọi tính năng AI đổi sang Ollama chỉ bằng ba biến môi trường.

## [2.3.2] - 2026-11-16

### Fixed
- Ca ORG-09 thử lại khi kiểm chứng sổ cái: ca COLD-03 chạy song song tạm sửa một tệp của tổ chức mặc định nên có lúc ORG-09 thấy lỗi giả. Chỉ sửa kiểm thử, mã sản phẩm không đổi.

## [2.3.1] - 2026-11-16

### Fixed
- Ca T1-SSO-10 in thêm nội dung trang Keycloak khi nhân viên không đăng nhập thẳng được, để tìm nguyên nhân lỗi chỉ xảy ra trên nhánh main.

## [2.3.0] - 2026-11-16

### Changed
- Trang giới thiệu dự án thiết kế lại bằng bộ công cụ Impeccable: bỏ chữ chuyển sắc, ánh sáng viền, biểu tượng emoji và lưới thẻ giống nhau; chuyển sang thế giới giấy tờ văn phòng (nền giấy, chữ serif, mực xanh), bảng kẻ các bước, bảng bằng chứng gắn với ca kiểm thử, con dấu "ĐÃ DUYỆT" đóng lên ảnh chụp. Bộ dò của Impeccable không báo lỗi nào.

### Added
- `PRODUCT.md`: bối cảnh sản phẩm, người dùng, thế giới thị giác và ràng buộc cho các lần thiết kế sau.

## [2.2.0] - 2026-11-16

### Changed
- Trang web giới thiệu dự án (GitHub Pages) viết lại thành một trang tự chứa `docs/index.html`: nền động, ảnh giao diện nghiêng 3D, số liệu đếm lên, thẻ tính năng, sơ đồ kiến trúc, thư viện ảnh, mục nói thẳng và hướng dẫn chạy thử. Thay `docs/index.md`.

## [2.1.0] - 2026-11-16

### Changed
- Giao diện: khối chào có số liệu nhanh ở Bàn làm việc, nền chuyển sắc, thanh điều hướng chuyển sắc, thẻ có đổ bóng, hiệu ứng vào trang (tắt khi người dùng chọn giảm chuyển động).
- README: phần đầu có tiêu đề, khẩu hiệu, lối tắt và bảng điểm nổi bật.

## [2.0.0] - 2026-11-16

Bản đóng băng nộp bài: gom các đợt 1.10.0 đến 1.14.0 và rà soát cuối; không đổi tính năng so với 1.14.0.

### Added
- `docs/NOP_BAI.md`: hướng dẫn nộp bài và danh sách kiểm tra trước hạn.
- Bước 6 và 7 của `scripts/demo-platform.mjs`: chữ ký số X.509 và NGSI-LD kèm vị trí.

### Changed
- Slide, kịch bản demo và báo cáo đối chiếu cập nhật theo tính năng thật (PKI phần mềm, NGSI-LD, DuckDB, OCR, quản trị tổ chức); số ca kiểm thử trên slide là 180+.
- Tuyến API đọc (`/signatures`, `/pki`, `/ngsi-ld`, `/orgs`) tách khỏi giới hạn 60 lần/phút của tuyến dữ liệu, tăng lên 300.

## [1.14.0] - 2026-11-16

### Added
- Quản trị người dùng của tổ chức: màn hình "Người dùng tổ chức" và `GET/POST /orgs/users`, khóa/mở lại tài khoản; giám đốc chỉ quản trị được tổ chức của mình (Keycloak Admin API).
- `scripts/org-create.mjs`: lập tổ chức mới kèm giám đốc đầu tiên.
- BI theo tổ chức: vai trò CSDL `bi_<tổ chức>` chỉ đọc view báo cáo của tổ chức đó (`08-tenant.sql`).
- Ca ORG-12..16 và UPG-01 (đường nâng cấp CSDL từ 1.8.2).

### Changed
- Xuất bản ứng dụng cấp quyền view báo cáo cho vai trò BI của tổ chức sở hữu.
- Tài liệu nâng cấp: áp 05..08, biến Keycloak cho bridge, phần Keycloak làm tay.

## [1.13.0] - 2026-11-16

### Added
- Không gian [I]: trạm `extractor` (poppler, Tesseract OCR tiếng Việt + Anh) đọc chữ từ PDF và ảnh vào chỉ mục tìm kiếm (profile `search`).
- Tìm ngữ nghĩa tùy chọn bằng Meilisearch lai: đặt `SEARCH_EMBEDDER`, tỉ lệ `SEARCH_SEMANTIC_RATIO`.
- Ca I-SEARCH-06 (PDF, ảnh, PDF quét), I-SEARCH-07 (ngữ nghĩa); tiện ích tạo PDF thử bằng mã.

### Changed
- Tìm kiếm quét nhiều trang kết quả (tối đa 1000) cho đến khi đủ kết quả người hỏi được xem, thay vì chỉ trang đầu 100 kết quả.
- I-07 không còn `todo`; copyleft poppler thêm vào THIRD_PARTY.

## [1.12.0] - 2026-11-16

### Added
- Không gian dữ liệu [D]: vị trí cảm biến (`lat`, `lon`), đầu ra NGSI-LD chỉ đọc (`GET /ngsi-ld/v1/entities`), trang "Bản đồ cảm biến" (SVG, không phụ thuộc thêm).
- SQL trên kho lạnh bằng DuckDB: `scripts/cold-sql.sh`, dịch vụ `lakehouse` (profile `lakehouse`).
- Ca IOT-08, COLD-05, LAKE-01; migration `07-geo.sql`; DuckDB và Python vào THIRD_PARTY.

### Fixed
- Tệp JSONL của kho lạnh có dòng bị ngắt khi hồ sơ có từ hai sự kiện (`json_agg` chèn xuống dòng): nay dùng `jsonb_agg`.

### Changed
- D-06 vẫn `todo` nhưng chỉ còn phần Parquet/Iceberg, NGSI-LD ghi và nền bản đồ.

## [1.11.0] - 2026-11-16

### Added
- Sao lưu tự động theo lịch: dịch vụ `backup` (profile `backup`, mặc định 24 giờ, giữ 7 bản); `restore.sh` khôi phục được từ bản chỉ có CSDL.
- GitOps nhẹ: `scripts/gitops.sh check|apply|watch`.
- Khóa theo cảm biến: số đo vượt ngưỡng đến cùng lúc không còn mở nhiều hồ sơ sửa chữa (IOT-07).
- Ca kiểm thử OPS-BACKUP, OPS-GITOPS, IOT-07.

### Changed
- Z-08 không còn `todo`; Z-10 ghi rõ phần GitOps nhẹ đã có.

## [1.10.0] - 2026-11-16

### Added
- Chữ ký số PKI phần mềm cho phê duyệt: CA riêng từng tổ chức, chứng thư X.509 cho người ký, mỗi duyệt/từ chối được ký RSA-SHA256 và lưu ở `event_signature` (chỉ thêm); khóa riêng mã hóa AES-256-GCM.
- `GET /signatures/verify`, `GET /pki/ca` qua cổng API; mục "Chữ ký số" trên trang hồ sơ; biến `PKI_MASTER_KEY`.
- Bộ kiểm thử `tests/pki.test.js` (PKI-01..07) và kiểm thử đơn vị `pki.test.js`; migration `06-pki.sql`.

### Changed
- Z-07 không còn là `todo`; giới hạn còn lại (HSM, CRL/OCSP, ký phía máy chủ) ghi trong tài liệu.

## [1.9.1] - 2026-11-16

### Added
- Workflow `packages.yml` tự tạo bản phát hành GitHub kèm `.tar.gz` khi gắn thẻ phiên bản (trước đây tạo thủ công); chạy lại được bằng `workflow_dispatch`.
- Hai ca `todo` trung thực: Z-10 (GitOps thật), Z-11 (gom nhật ký truy vết phân tán, trục sự kiện streaming).

### Fixed
- Hai liên kết trong tài liệu trỏ ra ngoài thư mục `docs/` bị 404 trên trang web (nay trỏ tới GitHub).

### Verified
- Slide trên trang GitHub Pages vừa khít màn hình 1280x720 (15 slide), mọi trang tài liệu trên Pages mở được.
- Áp `05-org.sql` lên CSDL có dữ liệu cũ: dòng cũ thành tổ chức mặc định, chạy lại không lỗi.

## [1.9.0] - 2026-11-15

### Added
- `scripts/demo-platform.mjs`: trình diễn nền tảng Tầng 1 trong hai phút (cảm biến mở hồ sơ sửa chữa, kho lạnh và kiểm chứng sổ cái, phả hệ, cách ly đa tổ chức, cổng API chặn token giả), không cần mở giao diện.
- Ba ca `todo` trung thực trong `tests/hpdi.test.js`: Z-07 (PKI), Z-08 (sao lưu theo lịch), Z-09 (WebSocket, MQTT).

### Changed
- Slide và kịch bản trình diễn 15 phút sắp lại theo đúng bốn nội dung Đề quy định (giải pháp và công nghệ; tính năng nền tảng và bài toán minh họa; kết quả và demo; định hướng). Trước đây nền tảng Tầng 1 và bốn nguyên lý chỉ chiếm vài phút cuối; nay chiếm mục 1, mục 2 và một cảnh demo riêng.
- Câu trả lời thường gặp của ban giám khảo cập nhật theo các tính năng mới (két bí mật, WAF, ẩn thông tin cá nhân, đa tổ chức đã có; PKI chưa).
- Trang web GitHub Pages cho dự án (`docs/_config.yml`, `docs/index.md`).

## [1.8.4] - 2026-11-15

### Added
- **Đa tổ chức (multi-tenancy)**: nhiều tổ chức dùng chung một hệ thống, cách ly bằng `org_id` ở CSDL và Hasura. Bảng `org`, cột `org_id` ở `app`, `submission`, `sensor`, `cold_archive`; hồ sơ luôn mang `org_id` của quy trình nhận nó (trigger). `infra/postgres/init/05-org.sql` chạy lại được trên CSDL đang dùng.
- Token mang claim `org_id` (Keycloak: thuộc tính người dùng cùng mapper), Hasura đọc thành `x-hasura-org-id` (mặc định `default`). Mọi quyền đọc, ghi của 4 vai trò đều thêm điều kiện tổ chức; thêm quan hệ `app` cho `app_version`, `app_change`, `app_issue`, `step_autonomy`.
- Kho lạnh mỗi tổ chức một chuỗi sổ cái riêng và thư mục riêng trong kho S3; cảm biến và ứng dụng sửa chữa gắn với tổ chức của giám đốc đăng ký; việc xuất kho hằng ngày chạy cho từng tổ chức.
- Tổ chức B để thử cách ly: `staffb1`, `managerb1`, `directorb1`. Giao diện hiện tên tổ chức cạnh vai trò.
- Bộ kiểm thử `tests/tenant.test.js` (ORG-01..11) và kiểm thử đơn vị cho `orgOf`.

### Changed
- `GET /archive`, `/archive/verify`, `POST /archive`, `GET /sensors` chỉ trả dữ liệu của tổ chức người gọi.
- Realm Keycloak khai báo thuộc tính `org_id` trong user profile (Keycloak 26 bỏ thuộc tính chưa khai báo).
- `tests/cold.test.js` COLD-03 chọn tệp của tổ chức mặc định (có thêm tổ chức B).

## [1.8.3] - 2026-11-15

### Changed
- README viết lại: chạy thử đặt lên đầu, thêm tóm tắt tiếng Anh, gom phần tính năng, bỏ các bảng trùng với tài liệu (bảng điểm vào của cổng API chuyển sang `docs/KY_THUAT.md`), nói thẳng các điểm chưa làm.

### Fixed
- `tests/cold.test.js` COLD-01: không còn giả định không có hồ sơ khác kết thúc cùng lúc (các tệp kiểm thử chạy song song).

## [1.8.2] - 2026-11-15

### Added
- **Hội tụ IT/OT** (nguyên lý (ii) của Đề): `POST /sensors` đăng ký cảm biến (giám đốc), `POST /telemetry/<mã>` nhận số đo bằng token thiết bị, `GET /sensors` là bản sao số. Số đo vượt ngưỡng tự mở hồ sơ sửa chữa đi qua quy trình duyệt của người; không mở trùng khi còn hồ sơ đang chạy. Bảng mới `infra/postgres/init/04-iot.sql`; mẫu `library/iot/sua_chua.json`.
- Bộ kiểm thử `tests/iot.test.js` (IOT-01..06) và kiểm thử đơn vị `sensors.test.js`.

### Changed
- `services/workflow-bridge/db.js`: hàm chạy SQL dùng chung (kho lạnh và cảm biến); giá trị NULL trả về `null` thay vì chuỗi "NULL".

## [1.8.1] - 2026-11-15

### Added
- **Kho dữ liệu lạnh** (nguyên lý (i) của Đề): hồ sơ đã kết thúc xuất ra JSONL trong bucket `dxlab-cold`; sổ cái `cold_archive` băm nối chuỗi, bất biến ở tầng CSDL; `POST /archive`, `GET /archive`, `GET /archive/verify` (chỉ giám đốc); tự chạy mỗi ngày. Bảng mới trong `infra/postgres/init/03-cold.sql` (đang chạy thì áp tệp này bằng psql, hoặc `docker compose down -v` rồi dựng lại).
- **Phả hệ dữ liệu** (nguyên lý (iii)): `GET /lineage` lấy tự động từ danh mục PostgreSQL.
- **Nạp hàng loạt**: `POST /ingest?app=<mã>` nhận CSV hoặc mảng JSON tối đa 500 dòng; từng dòng đi bằng token người nạp.
- Bộ kiểm thử `tests/cold.test.js` (COLD-01..04, LIN-01, ING-01..02) và kiểm thử đơn vị cho `cold.js`, `ingest.js`.

## [1.8.0] - 2026-11-15

### Added
- **Thời gian thực** (Z-03, WF-05): `GET /events` (SSE) qua cổng API; bridge đẩy nhịp mỗi khi hồ sơ, nhật ký, ứng dụng hay tệp đổi. Mọi màn hình dùng chung một kênh (`web/src/live.js`); kênh đứt thì tự hỏi định kỳ.
- **Đo tài nguyên** (RISK-03): `scripts/measure.sh` và ca OPS-08 (bản lõi dưới 5 GiB RAM, đo khoảng 3 GiB).
- Mục "Đối chiếu lần cuối với Đề thi" trong `docs/KIEM_THU.md` (RISK-01), nói thẳng phần chưa có: kho lạnh, IT/OT, phả hệ, chứng thư số.

### Changed
- Số lần hỏi máy chủ giảm rõ rệt: có kênh sống thì mỗi màn hình chỉ hỏi bù 30 giây một lần thay vì 3 đến 5 giây.

## [1.7.9] - 2026-11-15

### Added
- **Tường lửa ứng dụng web** (Z-02): Coraza + OWASP CRS đứng trước cổng API (profile `waf`, cổng 9081). SQL injection, XSS, đi ngược thư mục bị 403.
- **Két bí mật OpenBao** (Z-01): `scripts/vault.sh init|unseal|export|up`; mật khẩu, khóa, token chuyển từ `.env` vào két (profile `vault`).
- **Ẩn thông tin cá nhân** (Z-04): email, số điện thoại, CCCD, số thẻ bị thay bằng nhãn trước khi gửi tới máy chủ AI (`services/workflow-bridge/pii.js`).
- Ba ca Z-01, Z-02, Z-04 chuyển từ `todo` thành ca chạy thật; CI chạy chúng cùng các thành phần tùy chọn.

## [1.7.8] - 2026-11-15

### Security
- Kho đối tượng S3 (SeaweedFS) nay **bắt buộc xác thực AWS Signature V4**: yêu cầu không ký hoặc ký sai bị `403`. Khóa truy cập đặt trong `.env` (`S3_ACCESS_KEY`, `S3_SECRET_KEY`), chỉ cầu nối có khóa. Bộ ký `services/workflow-bridge/s3.js` dùng thư viện chuẩn của Node, kiểm chứng bằng ví dụ chính thức của AWS. Đóng DA-05 (#94).
- Ca kiểm thử mới T1-OBJ-09: không ký, ký sai bị 403; ký đúng đọc/ghi được.

## [1.7.7] - 2026-11-15

### Changed
- Các màn hình còn lại (Số liệu, Gửi hồ sơ, Trợ lý AI, Tài liệu, Soạn quy trình) dùng đủ hai ngôn ngữ Việt và Anh; đóng giai đoạn 2 của #111. Thời lượng ("2 giờ", "1,5 ngày"), bốn nấc tự chủ của trợ lý và tên nhóm hồ sơ cũng đổi theo ngôn ngữ.
- `web/src/hardcoded.test.js` nay chặn chữ Việt viết thẳng ở mọi màn hình, `lib.js` và `metrics.js`. Dòng là dữ liệu (giá trị nhóm lưu trong cơ sở dữ liệu) đánh dấu `i18n-ok`.

## [1.7.6] - 2026-11-15

### Added
- Dưới mỗi thẻ điểm H, P, D, I trên trang Số liệu có dòng "Việc đáng làm nhất": thành phần cộng được nhiều điểm nhất kèm việc cụ thể (`nextStep` trong `maturity.js`).
- Bảng xu hướng 4 tuần cho H và D, tính lại từ nhật ký tại từng mốc (`weeklyTrend`). P và I không có lịch sử nên không vẽ, và trang nói rõ điều đó.

## [1.7.5] - 2026-11-15

### Added
- Mục "Gợi ý cải tiến quy trình" trên trang Số liệu: bước chờ trung bình quá 48 giờ hoặc bị từ chối từ 40% (ít nhất 3 hồ sơ) được nêu cùng con số căn cứ, kèm cảnh báo vai trò chưa từng ký hồ sơ nào. Tính từ dữ liệu thật, không dùng AI (`web/src/hints.js`, có kiểm thử).
- Bàn làm việc đánh nhãn "Quá N giờ" cho hồ sơ chờ người xem quá 48 giờ.

## [1.7.4] - 2026-11-15

### Added
- Bàn làm việc của giám đốc báo "N bước duyệt đã đủ bằng chứng để nâng nấc tự chủ của trợ lý AI" kèm liên kết tới trang Trợ lý AI. Luật bằng chứng (10 quyết định thật, 90% khớp) dùng chung một mô-đun `web/src/autonomy.js` có kiểm thử; cơ sở dữ liệu vẫn là nơi chặn thật (`autonomy_guard`).
- Trang Số liệu (giám đốc) hiện độ khớp chung giữa trợ lý AI và người, hoặc hướng dẫn bắt đầu thu bằng chứng khi chưa có.

### Changed
- Trang Trợ lý AI dùng chung mô-đun bằng chứng thay vì bản sao trong trang.

## [1.7.3] - 2026-11-15

### Added
- Trang Số liệu có mục "Nhật ký và xuất dữ liệu": liệt kê hồ sơ đã xong nhưng thiếu nhật ký (có liên kết), và nút tải CSV hoặc JSON toàn bộ hồ sơ kèm nhật ký. Dữ liệu xuất chỉ gồm những gì người dùng được phép xem; CSV chặn công thức bảng tính.
- `web/src/exporter.js` và `incompleteLogs` trong `maturity.js`, có kiểm thử đơn vị. CI chạy toàn bộ `web/src/*.test.js` (trước đó bỏ sót flow, maturity, hardcoded).

## [1.7.2] - 2026-11-15

### Added
- Mọi dịch vụ chạy lâu có `restart: unless-stopped` và kiểm tra sức khỏe (trước đó chỉ 3 trong 9 dịch vụ có restart). Ca kiểm OPS-06 (cấu hình) và OPS-07 (cho tiến trình thoát đột ngột, Docker phải tự chạy lại).
- Dữ liệu mẫu có một vòng cải tiến quy trình thật: "Xin tạm ứng" lên phiên bản 2 qua đề xuất được giám đốc chấp nhận, một đề xuất khác bị từ chối.
- `tests/demo.check.js` và bước CI tương ứng: sau khi nạp dữ liệu mẫu, điểm H-P-D-I của các quy trình mẫu phải hợp lý.
- Trang Số liệu ghi rõ điểm tính từ bao nhiêu hồ sơ và quy trình.

### Fixed
- Trưởng phòng và giám đốc xem được mọi hồ sơ nhưng chỉ thấy nhật ký do chính họ ký (quyền đọc `submission_event`), nên trang Số liệu và điểm trưởng thành tính thiếu sự kiện: D "hồ sơ có nhật ký đủ" luôn 0%. Hai vai trò này nay đọc được toàn bộ nhật ký của hồ sơ họ được xem; người không liên quan vẫn không thấy. Ca kiểm D-04b.
- Điểm trưởng thành thấp (D, I gần 0) trên máy dev lâu ngày là do hàng trăm quy trình do bộ kiểm thử tạo ra lẫn vào mẫu số. Máy demo dựng sạch bằng `scripts/demo-reset.sh` cho điểm đúng; ghi chú trong KICH_BAN_DEMO.

## [1.7.1] - 2026-11-15

### Changed
- Bàn làm việc, Hồ sơ, Quy trình, hàng ô ký và hộp duyệt/từ chối dùng đủ hai ngôn ngữ Việt và Anh (#111, giai đoạn 1). Ngày giờ, số, thời gian tương đối và tên vai trò đổi theo ngôn ngữ đang chọn.

### Added
- Ca kiểm `web/src/hardcoded.test.js`: màn hình đã chuyển sang i18n mà còn chữ Việt viết thẳng thì kiểm thử đỏ.

## [1.7.0] - 2026-11-15

### Added
- Sơ đồ quy trình (`ProcessFlow.vue`, SVG, không thư viện ngoài) trong trang hồ sơ và trang Quy trình: bước đang chờ sáng lên, bước đã ký, bị từ chối hoặc bỏ qua (nét đứt kèm đường vòng) có trạng thái bằng chữ và ký hiệu chứ không chỉ màu; hồ sơ chuyển bước thì sơ đồ đổi theo ở lần cập nhật kế tiếp.
- Mức trưởng thành H-P-D-I (điểm 0 đến 100 cho từng không gian) ở trang Số liệu, tính từ dữ liệu thật, công thức công bố ở `docs/HUONG_DAN.md`; dưới 5 hồ sơ thì báo chưa đủ dữ liệu.
- `scripts/demo-reset.sh`: dựng lại hệ thống sạch và nạp dữ liệu mẫu cho mỗi lần diễn tập.
- Kiểm thử đơn vị `flow.test.js`, `maturity.test.js`.

### Changed
- Trạng thái từng bước tách thành `web/src/flow.js`, dùng chung cho hàng ô ký và sơ đồ.
- Dữ liệu mẫu có thêm 2 hồ sơ "Xin tạm ứng" (tổng 11) để số liệu của quy trình này đủ mẫu.

## [1.6.4] - 2026-11-15

### Fixed
- Chạy kiểm thử trên bản giải nén từ tarball (không có thư mục `.git`): các ca cần lịch sử commit hoặc thẻ (LUAT-02, 03, 05, PoF-1.2, 3.2, 3.4, 6.2) tự bỏ qua kèm lý do thay vì báo đỏ; `pof.test.js` không còn sập khi nạp.

## [1.6.3] - 2026-11-15

### Fixed
- Tìm kiếm: chỉ đánh dấu tài liệu là đã nạp sau khi Meilisearch xử lý xong tác vụ; tác vụ lỗi thì báo và lần sau thử lại (trước đây lỗi âm thầm, tài liệu không bao giờ được nạp lại).
- Tìm kiếm: hai lần nạp không còn chạy chồng nhau; tệp không phải dạng chữ chỉ xét một lần; tệp đọc lỗi chỉ thử tối đa 3 lần thay vì mỗi 10 giây mãi.

## [1.6.2] - 2026-11-15

### Fixed
- Ca PoF-1.3 không còn bị kẹt trong CI khi lần chạy trước trên `main` đang đỏ: trong CI chỉ đòi từng có lần chạy xanh gần đây, chạy cục bộ vẫn đòi lần gần nhất phải xanh.

## [1.6.1] - 2026-11-15

### Fixed
- Tìm kiếm: chỉ mục đôi khi được tạo không có khóa chính (hai bước tạo chỉ mục và đặt cấu hình chạy đua nhau), khiến Meilisearch từ chối ngầm mọi lần nạp tài liệu và ca I-SEARCH chập chờn trên CI. Nay chỉ định khóa chính ngay ở lệnh nạp.
- Tìm kiếm: chỉ mục bị mất thì tự dựng lại và nạp lại; một tệp đọc lỗi không còn chặn cả lần nạp; mọi lời gọi Hasura và S3 có hạn chờ; nhật ký ghi rõ mã lỗi.

## [1.6.0] - 2026-11-15

Tài liệu và trình diễn.

### Added
- `docs/HUONG_DAN.md`: hướng dẫn người dùng theo bốn không gian H/P/D/I.
- `docs/KY_THUAT.md`: sổ tay kỹ thuật và vận hành (dịch vụ, khởi động, cấu hình, dữ liệu nằm đâu, bảng sự cố thường gặp).
- `docs/KICH_BAN_DEMO.md`: kịch bản trình diễn 15 phút theo từng cảnh, danh sách chuẩn bị, câu hỏi thường gặp của ban giám khảo, xử lý sự cố trên sân khấu.
- `docs/slides/index.html`: slide 12 trang, một tệp HTML không thư viện ngoài.
- Ca kiểm thử LUAT-12: tài liệu có đủ, README dẫn tới, liên kết không gãy.

### Changed
- `docs/architecture.md` và README cập nhật theo hiện trạng (quét mã độc, MFA, TLS, giám sát, hỏi đáp có kiểm quyền, Kanban, lịch, vi/en); phần "Thử trong 3 phút" dùng đúng tên màn hình hiện tại; mục Định hướng phát triển và các việc gắn nhãn `good first issue`.

## [1.5.0] - 2026-11-15

Không gian [I]: hỏi đáp tài liệu có dẫn nguồn và kiểm quyền.

### Added
- **Hỏi đáp tài liệu** (`/hoi-dap`, `POST /ask`) và **tìm kiếm toàn văn** (`POST /search`) trên hồ sơ và tệp đính kèm dạng văn bản, bằng Meilisearch (profile `search`). Mỗi kết quả được Hasura kiểm lại bằng token của người hỏi, nên người không có quyền không bao giờ thấy nội dung, cả trong kết quả lẫn trong ngữ cảnh gửi cho AI. AI chỉ trả lời từ các đoạn tìm được, dẫn số nguồn.
- **Ollama** (profile `ai`) để chạy mô hình AI tại chỗ; hướng dẫn trong `docs/TRI_TUE.md`.
- Ca kiểm thử `tests/search.test.js` (I-SEARCH-01..05), kiểm thử đơn vị `search.test.js` và `snippet.test.js`.

### Chưa làm
- Tìm kiếm véc-tơ ngữ nghĩa (Qdrant), đọc PDF và OCR, vòng hỏi-đáp làm rõ khi AI sinh quy trình (GEN-10).

## [1.4.0] - 2026-11-15

An toàn và vận hành.

### Added
- **MFA**: trưởng phòng và giám đốc phải nhập OTP (TOTP) sau mật khẩu; nhân viên và kế toán chỉ cần mật khẩu (luồng `browser-mfa` của Keycloak, ca T1-SSO-10 đi qua trang đăng nhập thật).
- **Sao lưu và khôi phục**: `scripts/backup.sh`, `scripts/restore.sh` (ba cơ sở dữ liệu và kho tệp, kiểm mã băm trước khi ghi đè), ca `tests/restore.test.js` chạy trọn vòng trên hệ thống thật.
- **TLS tại biên** bằng Caddy và **giám sát** bằng Prometheus (số đo của cổng API), tách trong `docker-compose.optional.yml` với profile `tls` và `monitoring`; bản lõi không đổi.
- `docs/VAN_HANH.md`: hướng dẫn vận hành, `tests/ops.test.js`.

### Changed
- Keycloak tin header `X-Forwarded-*` để chạy sau proxy TLS.
- Ca Z-05 và Z-06 từ "todo" thành ca có kiểm chứng.

### Chưa làm
- Két bí mật (OpenBao), WAF, ẩn thông tin định danh (PII), sao lưu tự động theo lịch, Grafana (giấy phép AGPL-3.0, trái chính sách của dự án).

## [1.3.0] - 2026-11-15

Không gian [H] Con người số hoàn thiện hơn và giao diện nói rõ kiến trúc H-P-D-I.

### Added
- **Bảng công việc** (`/bang`): hồ sơ xếp cột Kanban theo tình trạng, cột "Chờ bạn" là việc riêng của người đăng nhập.
- **Lịch** (`/lich`): lưới tháng, hồ sơ theo ngày gửi và ngày hoàn tất.
- **Trang cá nhân và trung tâm thông báo** (`/ca-nhan`): thông tin, số hồ sơ, thông báo suy ra từ hồ sơ thật.
- Nhãn không gian **H / P / D / I** cạnh từng mục điều hướng.
- Đa ngôn ngữ **vi/en** không thêm thư viện (`web/src/i18n.js`): khung điều hướng và ba trang mới đã dịch; các trang cũ còn tiếng Việt.
- **ESLint** (`npm run lint`) chạy trong CI trước khi dựng frontend; kiểm thử đơn vị bộ khoá dịch.

### Changed
- Ca kiểm thử H-03 từ "todo" thành ca thật.

### Chưa làm
- Thông báo vẫn lấy bằng hỏi lại mỗi 4 giây, chưa phải Hasura subscription (gateway chưa nhận token qua WebSocket).

## [1.2.1] - 2026-11-15

Bản rà soát đúng luật: kiểm các điều khoản của Thể lệ và Đề thi ngoài bảng điểm PoF, và chuẩn bị hồ sơ nộp bài.

### Added
- `tests/luat.test.js` (LUAT-01 đến LUAT-11): kho công khai và nhận diện giấy phép, không tài liệu của BTC trong kho, lịch sử commit và danh sách người đóng góp không có công cụ/bot, không bí mật trong toàn bộ lịch sử, image container công khai, bản phát hành có ghi chú, Tầng 1 không giao diện, dựng bằng một lệnh, hồ sơ nộp bài.
- `docs/NOP_BAI.md`: câu hỏi hạn nộp gửi BTC, danh sách điều kiện đội, mẫu thư nộp bài đúng quy cách, danh sách kiểm tra trước khi gửi.

### Changed
- `docs/KIEM_THU.md` bổ sung nhóm LUAT, kết quả cài sạch từ bản phát hành và quét bí mật.

## [1.2.0] - 2026-11-15

### Added
- **GitHub Packages**: mỗi thẻ phiên bản tự động phát hành hai image lên `ghcr.io` (`dxlab-web`, `dxlab-workflow-bridge`) kèm nhãn nguồn và giấy phép; thêm `services/workflow-bridge/Dockerfile`. Cài từ mã nguồn bằng `docker compose` vẫn là cách chuẩn.

## [1.1.0] - 2026-11-15

Bản kiểm thử theo tiêu chuẩn: thay smoke test bằng bộ kiểm thử đối chiếu trực tiếp với đề thi và thể lệ, và vá các lỗi mà bộ kiểm thử tìm ra.

### Added
- Bộ kiểm thử `tests/` chạy trên hệ thống thật: Tầng 1 (SSO, cổng API, headless, dữ liệu cấu trúc và phi cấu trúc, luồng BPMN), không gian H-P-D-I (kể cả tấn công vào bộ sinh ứng dụng và gọi AI thật) và sáu tiêu chí PoF của thể lệ (kho, giấy phép, bản phát hành, dựng từ bản phát hành, thư viện đính kèm, tài liệu). Báo cáo: `docs/KIEM_THU.md`.
- **Trạm kiểm dịch mã độc ClamAV**: mọi tệp tải lên được quét trước khi lưu; tệp nhiễm bị từ chối (422), trạm hỏng thì từ chối luôn (503) thay vì cho qua.
- Chống dò mật khẩu ở Keycloak (khóa tạm thời sau 8 lần sai).
- Tiêu đề bảo mật cho ứng dụng web (CSP, chống nhúng khung, nosniff, Referrer-Policy, Permissions-Policy).
- Mẫu pull request, mẫu đề xuất tính năng, `CODE_OF_CONDUCT.md`.

### Security
- Nhật ký hành động trên hồ sơ **bất biến ở tầng cơ sở dữ liệu**: không UPDATE, DELETE hay TRUNCATE được, kể cả bằng quyền chủ sở hữu.
- Từ chối hồ sơ bắt buộc có lý do ở cơ sở dữ liệu, không chỉ ở giao diện (trước đây gọi thẳng API vẫn từ chối được không lý do).

### Changed
- CI chạy bộ kiểm thử thật thay cho smoke test; `scripts/smoke.sh` bị xóa.
- Kiểm tra phiên bản phát hành chấp nhận phiên bản mới hơn trên nhánh đang làm (thẻ được gắn sau khi gộp).

## [1.0.0] - 2026-11-15

Bản ổn định đầu tiên: quy trình như mã nguồn mở, giao diện làm lại, tệp đính kèm, số liệu và trợ lý AI "thử việc".

### Added
- **Trợ lý AI "thử việc"**: mỗi bước duyệt có bốn nấc tự chủ (người làm, chạy bóng, gợi ý, tự duyệt). Trợ lý cho ý kiến kèm lý do dựa trên hồ sơ và các quyết định gần đây của người ở bước đó; ở nấc 3 người duyệt thấy gợi ý, ở nấc 4 trợ lý tự duyệt hồ sơ hợp lệ còn từ chối luôn do người quyết.
- Nâng nấc bị cơ sở dữ liệu chặn nếu thiếu bằng chứng: chỉ giám đốc, từng nấc một, cần ≥ 10 quyết định thật của người và ≥ 90% khớp; dữ liệu mẫu không được tính. Hạ nấc ai có quyền cũng làm được.
- Trang "Trợ lý AI" cho trưởng phòng và giám đốc: nấc hiện tại, bằng chứng khớp, nâng/hạ nấc, các lần gần đây trợ lý so với người.
- `seed.js --ai-demo`: chạy bóng trợ lý trên 12 hồ sơ có người quyết định thật.

### Added (đã phát hành trước đó trong nhánh chính)
- **Tệp đính kèm hồ sơ** lưu trong kho S3 (SeaweedFS), đi qua cổng API; quyền xem/đính kèm theo đúng quyền của hồ sơ; tải về luôn dạng tệp đính kèm. Chọn tệp ngay trong form gửi hồ sơ hoặc thêm ở trang hồ sơ (tối đa 10 MB).
- Trang **Tài liệu** (không gian [H]): mọi tệp tôi được xem, có tìm kiếm.
- Trang **Số liệu** (không gian [D]) cho trưởng phòng và giám đốc: số hồ sơ, thời gian xử lý trung bình, tỷ lệ duyệt, bước chậm nhất, hồ sơ chờ lâu nhất; tính từ dữ liệu thật bằng mã có kiểm thử.
- Dữ liệu mẫu có thời gian dàn ra nhiều ngày để số liệu có ý nghĩa.

### Security
- Chỉ còn ba cổng mở ra máy chủ (web, cổng API, đăng nhập); Hasura, Flowable, kho S3 chỉ trong mạng nội bộ; tắt console Hasura; Keycloak chạy chế độ production.
- Ứng dụng web không còn được đăng nhập bằng mật khẩu trực tiếp; việc đó chuyển sang client riêng `dxlab-cli` cho smoke test và nạp dữ liệu mẫu.
- Quản lý và giám đốc xem được mọi hồ sơ để điều hành; các vai trò khác vẫn chỉ thấy hồ sơ liên quan tới mình.

### Changed
- Giấy phép các thành phần được đối chiếu với kho chính thức và đánh dấu đã xác minh trong `THIRD_PARTY.md`, kèm kết luận về tương thích.
- Tài liệu gửi giảng viên được cập nhật cho khớp công nghệ thực tế.

### Removed
- Các bảng `project`, `task`, `document` chưa được dùng (tệp đính kèm thay cho `document`).

### Changed
- **Làm lại toàn bộ giao diện theo hướng "bàn giấy văn phòng"**: màu mực bút bi xanh, con dấu đỏ khi duyệt, giấy nhớ cho lời nhắn của trợ lý; Be Vietnam Pro cho chữ, Noto Serif cho tên văn bản và chữ ký; biểu tượng Lucide.
- Trang chủ "Bàn làm việc" có lời chào, tóm tắt việc hôm nay, việc chờ bạn xử lý (duyệt ngay tại chỗ) và lối tắt gửi hồ sơ.
- Mỗi hồ sơ có số ("hồ sơ số 27") và trang riêng: nội dung, hàng ô ký (ai đã ký, ai đang chờ, bước nào không cần), nhật ký kể bằng câu.
- Từ chối hồ sơ bắt buộc ghi lý do để người gửi biết phải sửa gì.
- Soạn quy trình thành 3 bước dẫn dắt (bắt đầu, soạn, xuất bản); quy trình có mô tả ngắn và nhóm.
- Thanh điều hướng dưới đáy trên điện thoại; thông báo ngắn sau mỗi hành động; lời báo lỗi nói rõ cách khắc phục.

### Added
- **Quy trình là mã nguồn mở**: mỗi quy trình có lịch sử phiên bản bất biến kèm ghi chú thay đổi; sửa một quy trình đang chạy phải mở *đề xuất thay đổi*, được kiểm tra tự động, chạy thử trên các hồ sơ đã có (bao nhiêu hồ sơ đổi đường đi, thời gian chờ ước tính), và phải do người khác (giám đốc) chấp nhận mới phát hành.
- Trang "Quy trình": xem sơ đồ, so sánh thay đổi bằng lời thường, lịch sử phiên bản, góp ý và báo lỗi quy trình — mọi vai trò đều xem được.
- Bắt đầu từ kho quy trình mẫu ngay trong trang "Tạo ứng dụng"; tải quy trình đang soạn thành tệp JSON đúng định dạng `library/` để đóng góp lại.
- Hồ sơ ghi nhận phiên bản quy trình lúc gửi và hiển thị theo đúng phiên bản đó; nhật ký ghi tên người thực hiện.

### Changed
- Trưởng phòng không còn sửa thẳng được quy trình đã xuất bản (chỉ tạo mới hoặc mở đề xuất).

## [0.1.0] - 2026-11-14

Bản phát hành đầu tiên: nền tảng lõi chạy được từ đầu đến cuối và bộ sinh ứng dụng quy trình.

### Added
- Kho quy trình mẫu `library/` (tạm ứng, nghỉ phép, mua thiết bị, đề nghị thanh toán) và lệnh nạp dữ liệu mẫu cho bản demo.
- Khung dự án: LICENSE (Apache-2.0), README, CONTRIBUTING, THIRD_PARTY, CI, mẫu Issue/PR.
- Docker Compose khung tầng 1: PostgreSQL, Keycloak, Hasura, APISIX, lưu trữ đối tượng S3.
- **Bộ sinh ứng dụng quy trình**: quản lý khai báo một "bản mô tả ứng dụng" (các trường dữ liệu + các bước xử lý theo vai trò, có điều kiện); hệ thống tự biên dịch thành quy trình BPMN trên Flowable và view dữ liệu phẳng cho BI, không cần viết mã.
- **Ứng dụng web** (Vue 3, `web/`): đăng nhập SSO; trang "Tạo ứng dụng" (mô tả bằng lời → AI phác thảo → chỉnh sửa → xem sơ đồ → xuất bản); form gửi hồ sơ tự sinh từ bản mô tả; hộp việc theo vai trò với sơ đồ quy trình hiển thị bước đang chờ, bước đã qua, bước bị bỏ qua.
- Không ai được tự xử lý hồ sơ do chính mình gửi.
- **Trợ lý AI** (tùy chọn): mô tả quy trình bằng tiếng Việt → bản mô tả ứng dụng kèm câu hỏi làm rõ, để con người xem lại trước khi xuất bản. Dùng mọi máy chủ tương thích OpenAI (Ollama, vLLM, Mistral...).
- Rào chắn dữ liệu tại cơ sở dữ liệu: hồ sơ gửi vào phải khớp kiểu và trường bắt buộc đã khai báo.
- Nhật ký hành động chỉ-thêm trên từng hồ sơ; vai trò `director`, `accountant` và tài khoản mẫu tương ứng.
- Schema không gian [H] (project, task, document) và phân quyền theo dòng trong Hasura.
- Realm Keycloak `dxlab`: client `dxlab-app` (PKCE) và tài khoản mẫu; Hasura xác thực JWT bằng JWKS của Keycloak.
- Flowable REST 7.2.0 làm động cơ quy trình; dịch vụ `workflow-bridge` biên dịch ứng dụng và nối sự kiện Hasura với Flowable.
- Gateway kiểm tra JWT của Keycloak ngay tại biên (thiếu token trả 401), có CORS và giới hạn tần suất cho `/v1/graphql`.
- Smoke test `scripts/smoke.sh` chạy trong CI: đăng nhập → gateway → định nghĩa ứng dụng → 3 nhánh quy trình → phân quyền → view BI.

### Changed
- Thay MinIO bằng SeaweedFS 4.53 (Apache-2.0) vì image MinIO cộng đồng không còn trên Docker Hub.
