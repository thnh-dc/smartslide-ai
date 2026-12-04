// Built-in Demo Slide Deck so users can test gestures, transitions, laser pointer, zoom,
// and HDMI dual-screen mode immediately before importing their own .pptx file.

export function createDemoDeck() {
  return {
    name: 'SmartSlide Demo — Điều Khiển Bằng Cử Chỉ',
    width: 960,
    height: 540,
    slides: [
      {
        index: 0,
        title: 'Chào mừng đến SmartSlide AI',
        notes: 'Giới thiệu hệ thống trình chiếu thông minh điều khiển bằng cử chỉ bàn tay. Thử vẫy tay sang trái hoặc giơ ngón trỏ làm bút laser.',
        html: `
          <div class="pptx-slide-canvas demo-slide demo-hero" style="width:960px;height:540px;background:radial-gradient(circle at 20% 20%, #1d4ed8 0%, #0f172a 58%, #020617 100%);color:#f8fafc;">
            <div class="demo-badge">AI HAND GESTURE PRESENTATION</div>
            <h1 class="demo-title">SmartSlide <span>Gesture</span></h1>
            <p class="demo-subtitle">Hệ thống trình chiếu thông minh: Import trực tiếp file <strong>.PPTX</strong>, hiệu ứng chuyển cảnh 3D mượt mà & điều khiển hoàn toàn bằng cử chỉ bàn tay.</p>
            <div class="demo-pills">
              <div class="demo-pill">👋 Vẫy tay chuyển slide</div>
              <div class="demo-pill">☝️ Con trỏ Laser AI</div>
              <div class="demo-pill">🙌 Phóng to 2 tay</div>
              <div class="demo-pill">📺 Chế độ HDMI riêng biệt</div>
            </div>
          </div>`,
      },
      {
        index: 1,
        title: 'Hướng dẫn toàn bộ cử chỉ bàn tay',
        notes: 'Nhấn mạnh bước xác nhận 3 ngón (0.35s) cho tối đa 2 bàn tay trước khi điều khiển, cùng các thao tác Slide Sorter, Peace chọn/kéo và Bảng vẽ trắng.',
        html: `
          <div class="pptx-slide-canvas demo-slide" style="width:960px;height:540px;background:linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%);color:#f8fafc;padding:28px 42px;">
            <div class="demo-kicker">01 · ĐIỀU KHIỂN KHÔNG CHẠM</div>
            <h2 class="demo-h2" style="font-size:28px;margin-bottom:16px;">Toàn Bộ Cử Chỉ Bàn Tay Trên Hệ Thống</h2>
            <div class="demo-grid-3" style="gap:11px;">
              <div class="demo-card" style="padding:11px 13px;"><div class="demo-ico" style="font-size:20px;margin-bottom:4px;">🤟</div><h3 style="font-size:14px;margin-bottom:3px;">3 ngón (0.35s)</h3><p style="font-size:11.5px;">Xác nhận khóa tay (tối đa 2 tay, rời khung tự hủy).</p></div>
              <div class="demo-card" style="padding:11px 13px;"><div class="demo-ico" style="font-size:20px;margin-bottom:4px;">👌 / 👍</div><h3 style="font-size:14px;margin-bottom:3px;">OK / LIKE ngang (0.3s)</h3><p style="font-size:11.5px;">OK (chụm cái-trỏ, 3 ngón duỗi) → Slide tiếp; LIKE ngang → Slide trước.</p></div>
              <div class="demo-card" style="padding:11px 13px;"><div class="demo-ico" style="font-size:20px;margin-bottom:4px;">☝️</div><h3 style="font-size:14px;margin-bottom:3px;">Chỉ ngón trỏ</h3><p style="font-size:11.5px;">Bật bút Laser AI (hiển thị cả trên Slide & Bảng vẽ).</p></div>
              <div class="demo-card" style="padding:11px 13px;"><div class="demo-ico" style="font-size:20px;margin-bottom:4px;">✊✊</div><h3 style="font-size:14px;margin-bottom:3px;">Nắm 2 tay (0.45s)</h3><p style="font-size:11.5px;">Nắm chặt cả 2 tay đã xác nhận để mở / đóng Slide Sorter.</p></div>
              <div class="demo-card" style="padding:11px 13px;"><div class="demo-ico" style="font-size:20px;margin-bottom:4px;">✌️</div><h3 style="font-size:14px;margin-bottom:3px;">Peace (giữ 0.7s)</h3><p style="font-size:11.5px;">Chọn slide trong Sorter, chọn màu/cỡ bút Board, kéo vùng zoom.</p></div>
              <div class="demo-card" style="padding:11px 13px;"><div class="demo-ico" style="font-size:20px;margin-bottom:4px;">🖐️</div><h3 style="font-size:14px;margin-bottom:3px;">4 ngón gập cái (0.65s)</h3><p style="font-size:11.5px;">Giữ yên để mở / đóng Bảng vẽ trắng (Note/Board).</p></div>
              <div class="demo-card" style="padding:11px 13px;"><div class="demo-ico" style="font-size:20px;margin-bottom:4px;">🤙</div><h3 style="font-size:14px;margin-bottom:3px;">1 ngón út (Board)</h3><p style="font-size:11.5px;">Bút vẽ minh họa & viết thuật ngữ trực tiếp trên bảng.</p></div>
              <div class="demo-card" style="padding:11px 13px;"><div class="demo-ico" style="font-size:20px;margin-bottom:4px;">🧹</div><h3 style="font-size:14px;margin-bottom:3px;">Xòe tay (Board)</h3><p style="font-size:11.5px;">Vòng tròn tẩy ở đầu 4 ngón tay — quét trúng nét nào xóa nét đó.</p></div>
              <div class="demo-card" style="padding:11px 13px;"><div class="demo-ico" style="font-size:20px;margin-bottom:4px;">🙌</div><h3 style="font-size:14px;margin-bottom:3px;">2 tay đã xác nhận</h3><p style="font-size:11.5px;">Mở rộng / khép lại để phóng to / thu nhỏ slide mượt mà.</p></div>
            </div>
          </div>`,
      },
      {
        index: 2,
        title: 'Hiệu ứng chuyển tiếp ấn tượng',
        notes: 'Thử đổi hiệu ứng ở thanh công cụ bên dưới (3D Cube, Flip, Curtain, Vortex, Zoom Glow...) để xem sự khác biệt.',
        html: `
          <div class="pptx-slide-canvas demo-slide" style="width:960px;height:540px;background:linear-gradient(135deg, #064e3b 0%, #0f172a 65%, #1e293b 100%);color:#f8fafc;padding:44px 52px;">
            <div class="demo-kicker">02 · HIỆU ỨNG TRÌNH CHIẾU</div>
            <h2 class="demo-h2">8 Hiệu Ứng Chuyển Cảnh 3D & Điện Ảnh</h2>
            <div class="demo-grid-2">
              <div class="demo-feature">
                <h3>🧊 3D Cube & Card Flip</h3>
                <p>Chuyển động không gian 3 chiều mượt mà 60fps bằng GPU compositing, đồng bộ tức thì ra màn hình HDMI.</p>
              </div>
              <div class="demo-feature">
                <h3>🎭 Split Curtain & Vortex</h3>
                <p>Hiệu ứng mở màn sân khấu và xoáy không gian tạo điểm nhấn ấn tượng cho từng chương trình bày.</p>
              </div>
              <div class="demo-feature">
                <h3>✨ Zoom Glow & Depth Parallax</h3>
                <p>Hiệu ứng chiều sâu kết hợp ánh sáng dịu mắt, phù hợp cho bài thuyết trình công nghệ và sáng tạo.</p>
              </div>
              <div class="demo-feature">
                <h3>🎲 Chế độ Auto Mix</h3>
                <p>Tự động luân phiên hiệu ứng đẹp mắt mỗi lần chuyển slide để bài thuyết trình luôn sống động.</p>
              </div>
            </div>
          </div>`,
      },
      {
        index: 3,
        title: 'Chế độ xuất màn hình HDMI',
        notes: 'Bấm nút "Màn hình HDMI" để mở cửa sổ chỉ chứa slide. Kéo sang màn hình máy chiếu và bật toàn màn hình!',
        html: `
          <div class="pptx-slide-canvas demo-slide" style="width:960px;height:540px;background:linear-gradient(135deg, #312e81 0%, #0f172a 60%, #172554 100%);color:#f8fafc;padding:44px 52px;">
            <div class="demo-kicker">03 · DUAL-SCREEN PRESENTER</div>
            <h2 class="demo-h2">Tách Biệt Màn Hình Điều Khiển & HDMI</h2>
            <div class="demo-split">
              <div class="demo-panel-mock">
                <div class="mock-label">💻 Màn hình Laptop (Người thuyết trình)</div>
                <ul>
                  <li>Webcam nhận diện bàn tay & khung xương trực tiếp</li>
                  <li>Danh sách slide, ghi chú diễn giả & đồng hồ bấm giờ</li>
                  <li>Chọn hiệu ứng chuyển tiếp & cài đặt độ nhạy cử chỉ</li>
                </ul>
              </div>
              <div class="demo-panel-mock accent">
                <div class="mock-label">📺 Màn hình HDMI / Máy chiếu (Khán giả)</div>
                <ul>
                  <li><strong>Chỉ hiển thị duy nhất khu vực Slide</strong></li>
                  <li>Đồng bộ thời gian thực hiệu ứng chuyển cảnh</li>
                  <li>Đồng bộ tia Laser, Zoom và chế độ Màn hình đen</li>
                </ul>
              </div>
            </div>
          </div>`,
      },
      {
        index: 4,
        title: 'Sẵn sàng với file PPTX của bạn',
        notes: 'Bấm nút "Import .PPTX" ở cột công cụ bên trái hoặc kéo thả trực tiếp file PowerPoint vào giao diện!',
        html: `
          <div class="pptx-slide-canvas demo-slide demo-hero" style="width:960px;height:540px;background:radial-gradient(circle at 80% 30%, #7c3aed 0%, #0f172a 55%, #020617 100%);color:#f8fafc;">
            <div class="demo-badge">SẴN SÀNG TRẢI NGHIỆM</div>
            <h1 class="demo-title" style="font-size:48px;">Kéo thả file <span>.PPTX</span> của bạn!</h1>
            <p class="demo-subtitle">Mọi xử lý đọc PowerPoint và nhận diện cử chỉ bàn tay đều diễn ra 100% cục bộ trên máy của bạn — nhanh chóng và bảo mật tuyệt đối.</p>
            <div class="demo-pills">
              <div class="demo-pill">📂 Bấm "Import .PPTX" bên trái</div>
              <div class="demo-pill">📸 Bật Camera để thử cử chỉ</div>
              <div class="demo-pill">📺 Bấm "Xuất HDMI" để trình chiếu</div>
            </div>
          </div>`,
      },
    ],
  };
}
