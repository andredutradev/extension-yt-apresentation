(() => {
  const BUTTON_ID = "yt-second-screen-toolbar-button";
  const TOAST_ID = "yt-second-screen-toolbar-toast";
  const VIDEO_PATHS = ["/watch", "/shorts/", "/live/"];

  if (window.__ytSecondScreenToolbarInstalled) {
    return;
  }
  window.__ytSecondScreenToolbarInstalled = true;

  const monitorIcon = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 4.75A1.75 1.75 0 0 1 4.75 3h14.5A1.75 1.75 0 0 1 21 4.75v10.5A1.75 1.75 0 0 1 19.25 17H13v2h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2H4.75A1.75 1.75 0 0 1 3 15.25V4.75Zm2 0V15h14V5H5Zm8.3 2.55 3 3a1 1 0 0 1 0 1.4l-3 3a1 1 0 1 1-1.4-1.4l1.3-1.3H8a1 1 0 1 1 0-2h5.2l-1.3-1.3a1 1 0 0 1 1.4-1.4Z"/>
    </svg>
  `;

  const isVideoPage = () => {
    const path = window.location.pathname;
    return (
      VIDEO_PATHS.some((videoPath) =>
        videoPath.endsWith("/") ? path.startsWith(videoPath) : path === videoPath
      ) || window.location.hostname === "youtu.be"
    );
  };

  const showToast = (message, type = "info") => {
    document.getElementById(TOAST_ID)?.remove();

    const toast = document.createElement("div");
    toast.id = TOAST_ID;
    toast.className = `yt-second-screen-toast yt-second-screen-toast--${type}`;
    toast.setAttribute("role", "status");
    toast.textContent = message;
    document.body.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add("yt-second-screen-toast--visible"));
    window.setTimeout(() => {
      toast.classList.remove("yt-second-screen-toast--visible");
      window.setTimeout(() => toast.remove(), 180);
    }, 3200);
  };

  const setButtonState = (button, loading) => {
    button.disabled = loading;
    button.classList.toggle("yt-second-screen-button--loading", loading);
    button.setAttribute("aria-busy", String(loading));

    const label = button.querySelector(".yt-second-screen-button__label");
    if (label) {
      label.textContent = loading ? "Transferindo..." : "Segunda tela";
    }
  };

  const handleMove = (button) => {
    if (!isVideoPage()) {
      showToast("Abra um vídeo do YouTube para enviar à segunda tela.", "warning");
      return;
    }

    setButtonState(button, true);
    chrome.runtime.sendMessage({ action: "mover_e_fullscreen" }, (response) => {
      const errorMessage = chrome.runtime.lastError?.message;
      if (errorMessage || !response?.ok) {
        setButtonState(button, false);
        showToast("Não foi possível transferir o vídeo. Tente novamente.", "error");
        console.error("Falha ao mover vídeo para a segunda tela:", errorMessage || response?.error);
        return;
      }

      showToast("Enviando vídeo para a segunda tela...");

      // The tab normally leaves this window immediately. Restore the state if
      // Chrome keeps the page in place (for example, when there is one monitor).
      window.setTimeout(() => setButtonState(button, false), 4500);
    });
  };

  const createButton = () => {
    const button = document.createElement("button");
    button.id = BUTTON_ID;
    button.className = "yt-second-screen-button";
    button.type = "button";
    button.title = "Mover vídeo para a segunda tela";
    button.setAttribute("aria-label", "Mover vídeo para a segunda tela e abrir em tela cheia");
    button.setAttribute("aria-busy", "false");
    button.innerHTML = `
      <span class="yt-second-screen-button__icon">${monitorIcon}</span>
      <span class="yt-second-screen-button__label">Segunda tela</span>
    `;
    button.addEventListener("click", () => handleMove(button));
    return button;
  };

  const findToolbarTarget = () =>
    document.querySelector("ytd-masthead #buttons") ||
    document.querySelector("ytd-masthead #end #buttons") ||
    document.querySelector("ytd-masthead #end") ||
    document.querySelector("#masthead-container #end") ||
    document.querySelector("ytd-masthead #container");

  const ensureButton = () => {
    let button = document.getElementById(BUTTON_ID);
    const target = findToolbarTarget();

    if (!button) {
      button = createButton();
    }

    if (target) {
      button.classList.remove("yt-second-screen-button--floating");
      button.classList.add("yt-second-screen-button--docked");

      if (button.parentElement !== target) {
        target.insertBefore(button, target.firstElementChild);
      }
      return;
    }

    // YouTube frequently changes its masthead markup. Keep the control visible
    // even when none of the known toolbar containers is available.
    button.classList.remove("yt-second-screen-button--docked");
    button.classList.add("yt-second-screen-button--floating");

    if (!button.isConnected) {
      (document.body || document.documentElement).appendChild(button);
    }
  };

  let scheduled = false;
  const scheduleEnsureButton = () => {
    if (scheduled) {
      return;
    }

    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      ensureButton();
    });
  };

  ensureButton();
  document.addEventListener("yt-navigate-finish", scheduleEnsureButton);

  const observer = new MutationObserver(scheduleEnsureButton);
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
