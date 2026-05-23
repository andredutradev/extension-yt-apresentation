(() => {
  const RETRIES = 18;
  const RETRY_INTERVAL_MS = 180;
  const OVERLAY_STYLE_ID = "yt-second-screen-recover-style";
  const OVERLAY_ID = "yt-second-screen-recover-overlay";
  const OVERLAY_MAIN_BUTTON_ID = "yt-second-screen-recover-main";
  const OVERLAY_STATUS_ID = "yt-second-screen-recover-status";
  const COMPATIBILITY_FALLBACK_AFTER_ATTEMPTS = 2;
  const COMPATIBILITY_CHECK_DELAY_MS = 900;
  const LEGACY_STYLE_IDS = ["yt-second-screen-style", "yt-second-screen-cinema-style"];
  const LEGACY_CLASSES = ["yt-second-screen-fill", "yt-second-screen-cinema"];
  const LEGACY_PROMPT_STYLE_ID = "yt-second-screen-native-fullscreen-style";
  const LEGACY_PROMPT_ID = "yt-second-screen-native-fullscreen-button";

  if (window.__ytSecondScreenIntervalId) {
    clearInterval(window.__ytSecondScreenIntervalId);
    window.__ytSecondScreenIntervalId = null;
  }

  if (typeof window.__ytSecondScreenRemoveGestureHandlers === "function") {
    window.__ytSecondScreenRemoveGestureHandlers();
    window.__ytSecondScreenRemoveGestureHandlers = null;
  }

  let compatibilityFallbackRequested = false;

  const getPlayer = () =>
    document.querySelector("#movie_player") || document.querySelector(".html5-video-player");

  const getVideo = (player) =>
    player?.querySelector("video.html5-main-video") ||
    player?.querySelector("video") ||
    document.querySelector("#movie_player video.html5-main-video") ||
    document.querySelector("video.html5-main-video") ||
    document.querySelector("video");

  const getFullscreenButton = () => document.querySelector(".ytp-fullscreen-button");

  const isPlayerFullscreen = (player) =>
    Boolean(document.fullscreenElement) || Boolean(player?.classList?.contains("ytp-fullscreen"));

  const ensurePlaying = (video) => {
    if (!video || !video.paused) {
      return;
    }

    const playResult = video.play();
    if (playResult && typeof playResult.catch === "function") {
      playResult.catch(() => {});
    }
  };

  const waitMs = (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    });

  const ensureOverlayStyle = () => {
    if (document.getElementById(OVERLAY_STYLE_ID)) {
      return;
    }

    const style = document.createElement("style");
    style.id = OVERLAY_STYLE_ID;
    style.textContent = `
      #${OVERLAY_ID} {
        position: fixed;
        inset: 0;
        z-index: 2147483647;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(0, 0, 0, 0.42);
        backdrop-filter: blur(2px);
      }

      #${OVERLAY_ID} .yt-second-screen-card {
        width: min(92vw, 460px);
        background: rgba(15, 15, 15, 0.94);
        color: #fff;
        border: 1px solid rgba(255, 255, 255, 0.18);
        border-radius: 12px;
        padding: 16px;
        font-family: "Segoe UI", Tahoma, sans-serif;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
      }

      #${OVERLAY_ID} .yt-second-screen-title {
        margin: 0 0 8px 0;
        font-size: 16px;
        font-weight: 700;
      }

      #${OVERLAY_ID} .yt-second-screen-sub {
        margin: 0 0 12px 0;
        font-size: 13px;
        color: rgba(255, 255, 255, 0.82);
        line-height: 1.35;
      }

      #${OVERLAY_MAIN_BUTTON_ID} {
        width: 100%;
        border: none;
        border-radius: 10px;
        padding: 12px;
        font-size: 14px;
        font-weight: 700;
        cursor: pointer;
        background: #ff0000;
        color: #fff;
      }

      #${OVERLAY_MAIN_BUTTON_ID}:hover {
        background: #d60000;
      }

      #${OVERLAY_STATUS_ID} {
        margin: 10px 0 0 0;
        min-height: 16px;
        font-size: 12px;
        color: rgba(255, 255, 255, 0.78);
      }
    `;

    document.documentElement.appendChild(style);
  };

  const removeGuidedOverlay = () => {
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay) {
      overlay.remove();
    }
  };

  const setOverlayStatus = (text) => {
    const status = document.getElementById(OVERLAY_STATUS_ID);
    if (status) {
      status.textContent = text;
    }
  };

  const requestCompatibilityFallback = () => {
    if (compatibilityFallbackRequested) {
      return;
    }

    compatibilityFallbackRequested = true;
    chrome.runtime.sendMessage({ action: "force_debugger_fullscreen" }, (response) => {
      if (chrome.runtime.lastError || (response && response.ok === false)) {
        console.warn(
          "Fallback de compatibilidade falhou:",
          chrome.runtime.lastError?.message || response?.error
        );
      }
    });
  };

  const showGuidedOverlay = () => {
    if (isPlayerFullscreen(getPlayer())) {
      removeGuidedOverlay();
      return;
    }

    if (document.getElementById(OVERLAY_ID)) {
      return;
    }

    ensureOverlayStyle();

    const overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.innerHTML = `
      <div class="yt-second-screen-card">
        <p class="yt-second-screen-title">Ajuste final de tela cheia</p>
        <p class="yt-second-screen-sub">Clique uma vez no botao abaixo para restaurar tela cheia do player nesta janela.</p>
        <button id="${OVERLAY_MAIN_BUTTON_ID}" type="button">Aplicar tela cheia agora</button>
        <p id="${OVERLAY_STATUS_ID}"></p>
      </div>
    `;

    const mainButton = overlay.querySelector(`#${OVERLAY_MAIN_BUTTON_ID}`);
    if (mainButton) {
      mainButton.addEventListener("click", async () => {
        setOverlayStatus("Tentando restaurar fullscreen...");
        tryNativePlayerFullscreen();

        await waitMs(COMPATIBILITY_CHECK_DELAY_MS);

        if (isPlayerFullscreen(getPlayer())) {
          removeGuidedOverlay();
          return;
        }

        setOverlayStatus("Ativando modo de compatibilidade...");
        requestCompatibilityFallback();

        await waitMs(COMPATIBILITY_CHECK_DELAY_MS);

        if (isPlayerFullscreen(getPlayer())) {
          removeGuidedOverlay();
          return;
        }

        setOverlayStatus("Clique novamente para tentar outra vez.");
      });
    }

    document.body.appendChild(overlay);
  };

  const cleanupLegacyState = () => {
    let hadLegacyState = false;

    LEGACY_STYLE_IDS.forEach((id) => {
      const style = document.getElementById(id);
      if (style) {
        hadLegacyState = true;
        style.remove();
      }
    });

    const legacyPromptStyle = document.getElementById(LEGACY_PROMPT_STYLE_ID);
    if (legacyPromptStyle) {
      hadLegacyState = true;
      legacyPromptStyle.remove();
    }

    const legacyPromptButton = document.getElementById(LEGACY_PROMPT_ID);
    if (legacyPromptButton) {
      hadLegacyState = true;
      legacyPromptButton.remove();
    }

    LEGACY_CLASSES.forEach((className) => {
      if (
        document.documentElement.classList.contains(className) ||
        document.body.classList.contains(className) ||
        document.querySelector(`.${className}`)
      ) {
        hadLegacyState = true;
      }

      document.documentElement.classList.remove(className);
      document.body.classList.remove(className);

      const app = document.querySelector("ytd-app");
      if (app) {
        app.classList.remove(className);
      }

      document.querySelectorAll(`.${className}`).forEach((element) => {
        element.classList.remove(className);
      });
    });

    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";

    return hadLegacyState;
  };

  const resetLikelyLegacyInlineStyles = (player, video) => {
    if (player) {
      if (player.style.position === "fixed") {
        player.style.removeProperty("position");
      }

      if (player.style.top === "0px" || player.style.top === "0") {
        player.style.removeProperty("top");
      }

      if (player.style.left === "0px" || player.style.left === "0") {
        player.style.removeProperty("left");
      }

      if (player.style.inset === "0px" || player.style.inset === "0") {
        player.style.removeProperty("inset");
      }

      if (player.style.width === "100vw" || player.style.width === "100%") {
        player.style.removeProperty("width");
      }

      if (player.style.height === "100vh" || player.style.height === "100%") {
        player.style.removeProperty("height");
      }

      if (player.style.zIndex === "999999" || player.style.zIndex === "2147483647") {
        player.style.removeProperty("z-index");
      }

      if (player.style.background === "rgb(0, 0, 0)" || player.style.background === "#000") {
        player.style.removeProperty("background");
      }
    }

    if (video) {
      if (video.style.width === "100%") {
        video.style.removeProperty("width");
      }

      if (video.style.height === "100%") {
        video.style.removeProperty("height");
      }

      if (video.style.objectFit === "contain") {
        video.style.removeProperty("object-fit");
      }

      if (video.style.maxWidth === "100%") {
        video.style.removeProperty("max-width");
      }

      if (video.style.maxHeight === "100%" || video.style.maxHeight === "100vh") {
        video.style.removeProperty("max-height");
      }
    }
  };

  const tryNativePlayerFullscreen = () => {
    const player = getPlayer();
    const video = getVideo(player);
    const fullscreenButton = getFullscreenButton();

    if (!player && !video) {
      return false;
    }

    ensurePlaying(video);

    if (isPlayerFullscreen(player)) {
      return true;
    }

    if (fullscreenButton) {
      fullscreenButton.click();
    } else {
      const target = player || video || document.documentElement;
      const request =
        target?.requestFullscreen || target?.webkitRequestFullscreen || target?.mozRequestFullScreen;

      if (typeof request === "function") {
        try {
          request.call(target);
        } catch {
          // Request can fail without user gesture; handled by gesture fallback.
        }
      }
    }

    return true;
  };

  const installGestureFallback = () => {
    // Restore the previous reliable mode: trigger debugger compatibility path automatically.
    removeGuidedOverlay();
    requestCompatibilityFallback();
  };

  const recoverWithYouTubeApi = () => {
    const ytPlayer = document.getElementById("movie_player");
    if (!ytPlayer) {
      return;
    }

    if (typeof ytPlayer.playVideo === "function") {
      try {
        ytPlayer.playVideo();
      } catch {
        // Ignore API timing errors while page hydrates.
      }
    }
  };

  const hadLegacyState = cleanupLegacyState();
  if (hadLegacyState) {
    const initialPlayer = getPlayer();
    const initialVideo = getVideo(initialPlayer);
    resetLikelyLegacyInlineStyles(initialPlayer, initialVideo);
  }

  // Immediate attempts right after injection can still catch user activation
  // from the in-page click that triggered the move action.
  tryNativePlayerFullscreen();
  requestAnimationFrame(() => {
    tryNativePlayerFullscreen();
  });
  setTimeout(() => {
    tryNativePlayerFullscreen();
  }, 120);

  let attempts = 0;
  let autoFullscreenAttemptDone = false;
  window.__ytSecondScreenIntervalId = setInterval(() => {
    attempts += 1;

    const player = getPlayer();
    const video = getVideo(player);

    ensurePlaying(video);
    recoverWithYouTubeApi();

    const videoReady = Boolean(video) && video.readyState >= 2 && video.videoWidth > 0;

    if (videoReady && !autoFullscreenAttemptDone) {
      autoFullscreenAttemptDone = true;
      tryNativePlayerFullscreen();
    }

    if (!isPlayerFullscreen(player)) {
      if (attempts >= COMPATIBILITY_FALLBACK_AFTER_ATTEMPTS) {
        installGestureFallback();
      }
    } else if (typeof window.__ytSecondScreenRemoveGestureHandlers === "function") {
      window.__ytSecondScreenRemoveGestureHandlers();
      removeGuidedOverlay();
    }

    const done = videoReady && (isPlayerFullscreen(player) || attempts >= RETRIES);
    if (done || attempts >= RETRIES) {
      clearInterval(window.__ytSecondScreenIntervalId);
      window.__ytSecondScreenIntervalId = null;

      const finalPlayer = getPlayer();
      const finalVideo = getVideo(finalPlayer);
      ensurePlaying(finalVideo);
      recoverWithYouTubeApi();

      if (!isPlayerFullscreen(finalPlayer)) {
        tryNativePlayerFullscreen();
        installGestureFallback();
      } else if (typeof window.__ytSecondScreenRemoveGestureHandlers === "function") {
        window.__ytSecondScreenRemoveGestureHandlers();
        removeGuidedOverlay();
      }
    }
  }, RETRY_INTERVAL_MS);
})();
