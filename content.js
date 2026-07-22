(() => {
  const BUTTON_ID = "yt-second-screen-toolbar-button";
  const CLOSE_BUTTON_ID = "yt-second-screen-close-button";
  const BUTTON_GROUP_ID = "yt-second-screen-toolbar-actions";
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
  const closeIcon = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 3a1 1 0 0 0-1 1v1H4a1 1 0 1 0 0 2h1l.8 12.1A2 2 0 0 0 7.8 21h8.4a2 2 0 0 0 2-1.9L19 7h1a1 1 0 1 0 0-2h-3V4a1 1 0 0 0-1-1H8Zm1 2h6v1H9V5Zm-1.2 2h8.4l-.8 12H8.6l-.8-12Zm2.7 2a.75.75 0 0 1 .75.75v6.5a.75.75 0 0 1-1.5 0v-6.5A.75.75 0 0 1 10.5 9Zm3 0a.75.75 0 0 1 .75.75v6.5a.75.75 0 0 1-1.5 0v-6.5A.75.75 0 0 1 13.5 9Z"/>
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

  const handleCloseFinished = (button) => {
    button.disabled = true;
    button.classList.add("yt-second-screen-button--loading");

    chrome.runtime.sendMessage({ action: "close_finished_presentations" }, (response) => {
      button.disabled = false;
      button.classList.remove("yt-second-screen-button--loading");

      const errorMessage = chrome.runtime.lastError?.message;
      if (errorMessage || !response?.ok) {
        showToast("Não foi possível limpar as apresentações.", "error");
        return;
      }

      const closed = Number(response.closed) || 0;
      showToast(
        closed > 0
          ? `${closed} apresentação${closed > 1 ? "ões" : ""} encerrada${closed > 1 ? "s" : ""}.`
          : "Nenhuma apresentação concluída para fechar."
      );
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

  const createCloseButton = () => {
    const button = document.createElement("button");
    button.id = CLOSE_BUTTON_ID;
    button.className = "yt-second-screen-close-button";
    button.type = "button";
    button.title = "Fechar apresentações concluídas";
    button.setAttribute("aria-label", "Fechar janelas de apresentações que já terminaram");
    button.innerHTML = closeIcon;
    button.addEventListener("click", () => handleCloseFinished(button));
    return button;
  };

  const createButtonGroup = () => {
    const group = document.createElement("div");
    group.id = BUTTON_GROUP_ID;
    group.className = "yt-second-screen-actions";
    group.append(createButton(), createCloseButton());
    return group;
  };

  const findToolbarTarget = () =>
    document.querySelector("ytd-masthead #buttons") ||
    document.querySelector("ytd-masthead #end #buttons") ||
    document.querySelector("ytd-masthead #end") ||
    document.querySelector("#masthead-container #end") ||
    document.querySelector("ytd-masthead #container");

  const ensureButton = () => {
    let group = document.getElementById(BUTTON_GROUP_ID);
    const target = findToolbarTarget();

    if (!group) {
      document.getElementById(BUTTON_ID)?.remove();
      group = createButtonGroup();
    }

    if (target) {
      group.classList.remove("yt-second-screen-actions--floating");
      group.classList.add("yt-second-screen-actions--docked");

      if (group.parentElement !== target) {
        target.insertBefore(group, target.firstElementChild);
      }
      return;
    }

    // YouTube frequently changes its masthead markup. Keep the control visible
    // even when none of the known toolbar containers is available.
    group.classList.remove("yt-second-screen-actions--docked");
    group.classList.add("yt-second-screen-actions--floating");

    if (!group.isConnected) {
      (document.body || document.documentElement).appendChild(group);
    }
  };

  const observedVideos = new WeakSet();
  const bindVideoEndListeners = () => {
    document.querySelectorAll("video").forEach((video) => {
      if (observedVideos.has(video)) {
        return;
      }

      observedVideos.add(video);
      video.addEventListener("ended", () => {
        if (!Number.isFinite(video.duration) || video.duration <= 0) {
          return;
        }

        chrome.runtime.sendMessage({ action: "video_finished" }, () => {
          if (chrome.runtime.lastError) {
            console.warn("Não foi possível avisar o término do vídeo:", chrome.runtime.lastError.message);
          }
        });
      });
    });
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
      bindVideoEndListeners();
    });
  };

  ensureButton();
  bindVideoEndListeners();
  document.addEventListener("yt-navigate-finish", scheduleEnsureButton);

  const observer = new MutationObserver(scheduleEnsureButton);
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
