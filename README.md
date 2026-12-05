# SmartSlide

SmartSlide là ứng dụng web hỗ trợ trình chiếu slide điều khiển trực tiếp bằng cử chỉ bàn tay qua webcam, không cần chuột hay bút trình chiếu rời. Dự án được triển khai online trên Vercel tại **https://smartslide-ai-pi.vercel.app**.

## Hệ thống làm được gì?

- **Import trực tiếp `.PPTX` và `.PDF`:** Kéo thả hoặc chọn file ngay trên trình duyệt. File `.PDF` được dựng độ nét cao để giữ nguyên 100% font chữ và bố cục gốc. Các bài đã mở được tự động lưu lại trong *Lịch sử thuyết trình* (IndexedDB) theo từng tài khoản.
- **Điều khiển bằng cử chỉ tay (MediaPipe):**
  - **3 ngón (trỏ – giữa – áp út, giữ 0.35s):** Xác nhận bàn tay điều khiển (áp dụng cho cả tay thứ 2 để tránh nhiễu).
  - **Ký hiệu OK (0.3s):** Sang slide tiếp theo (hoặc cuộn xuống khi đang mở Slide Sorter).
  - **LIKE nằm ngang (0.3s):** Quay lại slide trước (hoặc cuộn lên trong Slide Sorter).
  - **Chỉ ngón trỏ:** Bật tia laser ảo theo đầu ngón tay.
  - **Nắm 2 tay cùng lúc (0.45s):** Mở / đóng Slide Sorter (4 slide mỗi hàng).
  - **Ký hiệu Peace (giữ 0.7s):** Chọn slide trong Slide Sorter hoặc chọn màu/cỡ bút trong Bảng vẽ.
  - **4 ngón gập ngón cái (giữ yên 0.65s):** Mở / đóng Bảng vẽ trắng (Board).
  - **1 ngón út (trong Board):** Vẽ minh họa, viết thuật ngữ trực tiếp.
  - **Xòe 5 ngón (trong Board):** Cục tẩy ở đầu 4 ngón tay, quét trúng nét nào xóa nét đó.
- **Xác thực gương mặt (Facial Authentication):** Người dùng có thể đăng ký 3–5 ảnh gương mặt trong mục *Quản lý thông tin cá nhân*. Khi thuyết trình, nếu webcam xác thực đúng chủ tài khoản (>= 65%), hệ thống sẽ khóa nhận diện gương mặt đó, tự phân biệt tay chủ tài khoản với người đứng cạnh và cho phép điều khiển tay chính ngay mà không cần giơ 3 ngón.
- **Hỗ trợ 2 màn hình HDMI:** Bấm *Xuất HDMI* để mở riêng cửa sổ chỉ hiển thị slide/bảng vẽ/laser đưa sang máy chiếu, còn màn hình laptop giữ lại webcam và bảng điều khiển.
- **Tài khoản & Quản trị:** Đăng ký bằng email, đăng nhập, quản lý hồ sơ, cùng trang quản trị riêng dành cho Admin (thống kê, quản lý tài khoản, cài đặt hệ thống, xuất CSV và nhật ký hoạt động).

## Công nghệ sử dụng

- **Frontend:** HTML, CSS, JavaScript (ES Modules), JSZip (đọc `.pptx`), PDF.js (đọc `.pdf`), Lucide Icons.
- **Nhận diện trên trình duyệt:** `@mediapipe/tasks-vision` (Hand Landmarker 21 điểm) và `onnxruntime-web` chạy mô hình YuNet + SFace (`.onnx`) hoàn toàn cục bộ, không gửi video webcam lên server.
- **Backend & Lưu trữ:** Vercel Serverless Functions (`api/index.js`), Upstash Redis (lưu tài khoản, cấu hình, rate limit đăng nhập và nhật ký), IndexedDB (lưu lịch sử file thuyết trình trên máy người dùng).

## Chạy thử trên máy (Local)

Yêu cầu Node.js >= 18.

```bash
npm install
npm run build
npm start
```

Sau đó mở trình duyệt tại `http://localhost:5173`.

## Deploy trên Vercel

1. Đẩy source lên GitHub và import vào Vercel (tự đọc cấu hình từ `vercel.json`).
2. Trong tab **Storage** của Vercel, tạo và kết nối **Upstash Redis** (gói miễn phí).
3. Trong **Settings → Environment Variables**, thêm biến `SESSION_SECRET` (chuỗi ngẫu nhiên bất kỳ) rồi Redeploy.
