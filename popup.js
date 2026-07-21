const moveButton = document.getElementById("btn-enviar");
const buttonLabel = moveButton?.querySelector(".button-label");
const statusElement = document.getElementById("status");

if (!moveButton || !buttonLabel || !statusElement) {
  console.error("Interface do popup incompleta.");
} else {
  moveButton.addEventListener("click", async () => {
    try {
      setLoading(true);
      setStatus("Preparando a transferência...");

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const parsedUrl = parseUrl(typeof tab?.url === "string" ? tab.url : "");
      const isYouTube =
        parsedUrl !== null &&
        (parsedUrl.hostname === "youtu.be" || parsedUrl.hostname.endsWith("youtube.com"));
      const isVideoPage =
        parsedUrl !== null &&
        (parsedUrl.pathname === "/watch" ||
          parsedUrl.pathname.startsWith("/shorts/") ||
          parsedUrl.pathname.startsWith("/live/") ||
          parsedUrl.hostname === "youtu.be");

      if (!tab || typeof tab.id !== "number" || !isYouTube || !isVideoPage) {
        setLoading(false);
        setStatus("Abra um vídeo do YouTube antes de continuar.", true);
        return;
      }

      await requestMoveAndFullscreen(tab.id);
      setStatus("Enviando para a segunda tela...");
      window.setTimeout(() => window.close(), 350);
    } catch (error) {
      console.error("Falha ao iniciar mover_e_fullscreen:", error);
      setLoading(false);
      setStatus("Não foi possível executar a ação. Tente novamente.", true);
    }
  });
}

function setLoading(loading) {
  moveButton.disabled = loading;
  moveButton.classList.toggle("is-loading", loading);
  buttonLabel.textContent = loading ? "Transferindo..." : "Enviar para segunda tela";
}

function setStatus(message, isError = false) {
  statusElement.textContent = message;
  statusElement.classList.toggle("error", isError);
}

function parseUrl(urlString) {
  try {
    return new URL(urlString);
  } catch {
    return null;
  }
}

function requestMoveAndFullscreen(tabId) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ action: "mover_e_fullscreen", tabId }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      if (response && response.ok === false) {
        reject(new Error(response.error || "invalid_response"));
        return;
      }

      resolve(response);
    });
  });
}
