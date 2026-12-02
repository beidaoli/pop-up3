可将自己录制的泡泡纸爆破声放到这里（WAV 或当前浏览器支持的其他音频格式）。
编辑 script.js 顶部 CONFIG.sampleUrls，例如 ['assets/audio/pop-01.wav','assets/audio/pop-02.wav']。
音频通过 fetch 加载，使用本地 HTTP 静态服务打开页面。
未配置录音、尚未加载或加载失败时，自动使用 Web Audio 合成音。
