const moveButton = document.getElementById("btn-enviar");

if (!moveButton) {
  console.error("Elemento btn-enviar nao encontrado no popup.");
} else {
  moveButton.addEventListener("click", async () => {
    try {
      moveButton.disabled = true;
      moveButton.textContent = "Executando...";

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const tabUrl = typeof tab?.url === "string" ? tab.url : "";
      const parsedUrl = parseUrl(tabUrl);

      const isYouTube =
        parsedUrl !== null &&
        (parsedUrl.hostname === "youtu.be" || parsedUrl.hostname.endsWith("youtube.com"));

      const isVideoPage =
        parsedUrl !== null &&
        (parsedUrl.pathname === "/watch" ||
          parsedUrl.pathname.startsWith("/shorts/") ||
          parsedUrl.hostname === "youtu.be");

      if (!tab || typeof tab.id !== "number" || !isYouTube || !isVideoPage) {
        moveButton.disabled = false;
        moveButton.textContent = "Mover e aplicar tela cheia";
        alert("Abra a extensao em uma pagina de video do YouTube.");
        return;
      }

      await requestMoveAndFullscreen(tab.id);

      window.close();
    } catch (error) {
      console.error("Falha ao iniciar mover_e_fullscreen:", error);
      moveButton.disabled = false;
      moveButton.textContent = "Mover e aplicar tela cheia";
      alert("Nao foi possivel executar a acao.");
    }
  });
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
    chrome.runtime.sendMessage(
      {
        action: "mover_e_fullscreen",
        tabId
      },
      (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }

        if (response && response.ok === false) {
          reject(new Error(response.error || "invalid_response"));
          return;
        }

        resolve(response);
      }
    );
  });
}
