# SSK GAMING — bộ khung triển khai backend

## Có gì trong bộ này
- Website có danh sách sản phẩm lấy từ PostgreSQL.
- Tạo đơn hàng; máy chủ tự tính giá từ cơ sở dữ liệu (không tin giá do trình duyệt gửi).
- Mỗi đơn có mã riêng và trạng thái `pending_payment`.
- Trang `/admin.html` đăng nhập bằng thông tin cấu hình trên máy chủ.
- Chủ shop chỉ có thể chuyển đơn sang `paid` sau khi tự kiểm tra tiền thực nhận.
- Không có tự động giao vật phẩm; trạng thái thanh toán không đồng nghĩa đã giao hàng.

## Cảnh báo trước khi dùng tiền thật
Đây là mã nguồn khởi đầu cần được người lớn/giám hộ cùng kiểm tra, cấu hình, kiểm thử và triển khai. Chưa kết nối API ngân hàng, chưa có webhook tự động, chưa có QR động, chưa có hệ thống giao hàng. Không công khai nhận tiền trước khi kiểm thử bảo mật và quy trình xử lý hoàn tiền/tranh chấp. Không lưu mật khẩu game, OTP, mã khôi phục hoặc dữ liệu thẻ cào.

## Triển khai cần người lớn hỗ trợ
1. Tạo PostgreSQL database trên dịch vụ hosting phù hợp; chạy `schema.sql`.
2. Tạo tài khoản hosting backend (ví dụ Render) và deploy repository này dưới dạng Node Web Service.
3. Cấu hình các biến môi trường theo `.env.example` trên trang quản trị hosting — không đưa `.env` hoặc DATABASE_URL lên GitHub.
4. Tạo mật khẩu ADMIN mạnh; tạo bcrypt hash bằng lệnh:
   `node -e "const b=require('bcryptjs'); console.log(b.hashSync('MAT_KHAU_MOI',12))"`
   Thay chuỗi tạm bằng mật khẩu riêng do người lớn quản lý. Không gửi mật khẩu cho ChatGPT.
5. Thêm sản phẩm và giá thật vào bảng `products`, ví dụ:
   `INSERT INTO products(name,category,description,price_vnd) VALUES ('Robux','Roblox','Gói Robux',20000);`
6. Cấu hình thông tin tài khoản nhận tiền trong biến môi trường trên hosting. Chủ tài khoản phải kiểm tra ngân hàng và tuân thủ điều khoản dịch vụ.
7. Kiểm thử đơn giả với giá trị nhỏ/không chuyển tiền; xác nhận rằng không tự chuyển sang `paid`. Chỉ khi đã kiểm tra tiền thật mới xác nhận.
8. Dùng tên miền HTTPS. Thiết lập sao lưu database, giám sát lỗi và quy trình hỗ trợ/hoàn tiền.

## Chạy thử nội bộ
- Node.js 20+
- `npm install`
- Copy `.env.example` thành `.env`, điền cấu hình.
- Chạy `npm start`.
- Mở `/` và `/admin.html`.

Không commit `.env`. Không dùng dữ liệu demo hoặc đơn giả để thông báo đã nhận tiền.
