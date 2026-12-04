# SmartSlide — Hệ Thống Trình Chiếu Slide Thông Minh Bằng Cử Chỉ Tay

Ứng dụng web chạy cục bộ cho phép **import trực tiếp file `.pptx`**, trình chiếu với **8 hiệu ứng chuyển cảnh 3D/điện ảnh**, điều khiển không chạm bằng **cử chỉ bàn tay (MediaPipe Hand Landmarker)** và hỗ trợ **chế độ xuất màn hình HDMI riêng biệt** (chỉ hiển thị khu vực slide trên máy chiếu).

## Khởi chạy nhanh

Yêu cầu [Node.js](https://nodejs.org/) >= 18 và trình duyệt Chrome hoặc Edge.

```bash
npm install
npm start
```

Mở trình duyệt tại: **http://localhost:5173**

## Bố cục giao diện

- **Góc trên trái:** Webcam nhận diện bàn tay trực tiếp kèm khung xương 21 điểm và trạng thái cử chỉ.
- **Góc dưới trái:** Import file `.pptx` (hoặc kéo thả), danh sách slide thu nhỏ, cài đặt độ nhạy cử chỉ & ghi chú diễn giả.
- **Góc trên phải (Khu vực chính / HDMI):** Hiển thị slide và hiệu ứng trình chiếu. Khi bấm **📺 Xuất HDMI** hoặc **⛶ Toàn màn**, chỉ khu vực này được hiển thị trên máy chiếu.
- **Góc dưới phải:** Thanh điều khiển chuyển slide, chọn hiệu ứng chuyển tiếp, bút laser, zoom, màn hình tạm nghỉ và đồng hồ bấm giờ.

## Cử chỉ bàn tay

| Cử chỉ | Tác dụng |
|---|---|
| 👋← **Vẫy sang trái (xòe tay)** | Chuyển sang slide tiếp theo |
| 👋→ **Vẫy sang phải (xòe tay)** | Quay lại slide trước |
| 🫰 **Búng tay** | Chuyển slide tiếp theo + hiệu ứng sáng |
| ✌️ **Ký hiệu Peace (giữ 0.35s)** | Chuyển sang slide tiếp theo (cử chỉ tĩnh) |
| ☝️ **Chỉ ngón trỏ** | Bật con trỏ Laser AI di chuyển theo đầu ngón tay |
| 🙌 **Mở / khép 2 tay** | Phóng to / Thu nhỏ slide |
| ✊ **Nắm chặt tay (giữ 0.85s)** | Tắt / Bật màn hình đen tạm nghỉ |

## Phím tắt

- `←` / `→` / `Space`: Chuyển slide trước / sau
- `F`: Toàn màn hình chỉ khu vực Slide
- `H`: Mở cửa sổ trình chiếu HDMI riêng biệt (đồng bộ thời gian thực)
- `C`: Bật / Tắt Camera
- `L`: Bật / Tắt bút Laser bằng chuột
- `B`: Bật / Tắt màn hình đen tạm nghỉ
- `+` / `-` / `0`: Phóng to / Thu nhỏ / Đặt lại 100%
