const WINDOW_SETTLE_MS = 520;
const POST_MOVE_INJECTION_DELAY_1_MS = 620;
const POST_MOVE_INJECTION_DELAY_2_MS = 1400;
const DEBUGGER_PROTOCOL_VERSION = "1.3";
const PRESENTATIONS_STORAGE_KEY = "secondScreenPresentations";

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "mover_e_fullscreen") {
    const tabId =
      typeof request.tabId === "number"
        ? request.tabId
        : typeof sender?.tab?.id === "number"
          ? sender.tab.id
          : null;

    if (typeof tabId !== "number") {
      sendResponse({ ok: false, error: "missing_tab" });
      return false;
    }

    // Respond immediately to keep callers from hitting "message port closed"
    // while the service worker continues the move/fullscreen flow.
    sendResponse({ ok: true, accepted: true });

    try {
      moveTabToSecondScreen(tabId, () => {});
    } catch (error) {
      console.error("Falha ao iniciar mover_e_fullscreen:", error);
    }

    return false;
  }

  if (request.action === "force_debugger_fullscreen") {
    const tabId =
      typeof request.tabId === "number"
        ? request.tabId
        : typeof sender?.tab?.id === "number"
          ? sender.tab.id
          : null;

    if (typeof tabId !== "number") {
      sendResponse({ ok: false, error: "missing_tab" });
      return false;
    }

    sendResponse({ ok: true, accepted: true });

    try {
      forceNativeFullscreenWithDebugger(tabId, () => {});
    } catch (error) {
      console.error("Falha ao iniciar fallback de compatibilidade:", error);
    }

    return false;
  }

  if (request.action === "video_finished") {
    const tabId = typeof sender?.tab?.id === "number" ? sender.tab.id : null;

    if (typeof tabId !== "number") {
      sendResponse({ ok: false, error: "missing_tab" });
      return false;
    }

    markPresentationFinished(tabId, (presentation) => {
      if (presentation) {
        closePresentation(presentation, () => {});
      }
    });

    sendResponse({ ok: true, accepted: true });
    return false;
  }

  if (request.action === "close_finished_presentations") {
    closeFinishedPresentations((closed) => {
      sendResponse({ ok: true, closed });
    });
    return true;
  }

  sendResponse({ ok: false, error: "invalid_request" });
  return false;
});

function moveTabToSecondScreen(tabId, done) {
  const safeDone = createOnceCallback(done);

  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError || typeof tab?.windowId !== "number") {
      console.error("Nao foi possivel identificar a janela da aba:", chrome.runtime.lastError);
      applyFallback(tabId, safeDone);
      return;
    }

    const sourceWindowId = tab.windowId;

    chrome.windows.get(sourceWindowId, {}, (sourceWindow) => {
      if (chrome.runtime.lastError || typeof sourceWindow?.id !== "number") {
        console.error("Nao foi possivel obter a janela atual:", chrome.runtime.lastError);
        applyFallback(tabId, safeDone);
        return;
      }

      const sourceBounds = getWindowBounds(sourceWindow);

      if (!chrome.system || !chrome.system.display || typeof chrome.system.display.getInfo !== "function") {
        console.warn("API chrome.system.display indisponivel; tentando heuristica de segunda tela.");
        moveWithHeuristic(tabId, sourceBounds, sourceWindowId, safeDone);
        return;
      }

      chrome.system.display.getInfo((displays) => {
        if (chrome.runtime.lastError || !Array.isArray(displays)) {
          console.error("Erro ao obter informacoes de tela:", chrome.runtime.lastError);
          moveWithHeuristic(tabId, sourceBounds, sourceWindowId, safeDone);
          return;
        }

        const sourceDisplay = findDisplayByPoint(displays, getWindowCenter(sourceBounds));
        const targetDisplay = pickTargetDisplay(displays, sourceDisplay?.id);

        if (!targetDisplay) {
          console.warn(
            "Nao foi encontrada outra tela. Aplicando fallback na tela atual.",
            {
              totalDisplays: displays.length,
              displayIds: displays.map((display) => display.id),
              sourceDisplayId: sourceDisplay?.id
            }
          );
          applyFallback(tabId, safeDone);
          return;
        }

        moveToTargetDisplay(tabId, sourceWindowId, targetDisplay.bounds, safeDone);
      });
    });
  });
}

function moveToTargetDisplay(tabId, sourceWindowId, bounds, done) {
  // Keep previous behavior: only the target tab goes to a new window.
  createWindowOnBounds(tabId, bounds, done);
}

function createWindowOnBounds(tabId, bounds, done) {
  chrome.windows.create(
    {
      tabId,
      left: bounds.left,
      top: bounds.top,
      width: bounds.width,
      height: bounds.height,
      focused: true
    },
    (newWindow) => {
      if (chrome.runtime.lastError || typeof newWindow?.id !== "number") {
        console.error("Erro ao criar nova janela na tela alvo:", chrome.runtime.lastError);
        applyFallback(tabId, done);
        return;
      }

      trackPresentation(tabId, newWindow.id);
      finalizeWindowAndAutomate(newWindow.id, tabId, done);
    }
  );
}

function moveWithHeuristic(tabId, sourceBounds, sourceWindowId, done) {
  const candidate = {
    left: sourceBounds.left + sourceBounds.width,
    top: sourceBounds.top,
    width: sourceBounds.width,
    height: sourceBounds.height
  };

  moveToTargetDisplay(tabId, sourceWindowId, candidate, done);
}

function finalizeWindowAndAutomate(windowId, tabId, done) {
  setTimeout(() => {
    chrome.tabs.update(tabId, { active: true }, () => {
      if (chrome.runtime.lastError) {
        console.warn("Nao foi possivel ativar a aba alvo:", chrome.runtime.lastError.message);
      }
    });

    chrome.windows.update(windowId, { focused: true }, () => {
      if (chrome.runtime.lastError) {
        console.error("Erro ao focar a janela de destino:", chrome.runtime.lastError);
      }

      // Run multiple quick injections right after moving the tab to maximize
      // the chance of entering native player fullscreen without extra clicks.
      injectFullscreenScriptWithRetries(tabId, done);
      setTimeout(() => injectFullscreenScriptWithRetries(tabId, done), POST_MOVE_INJECTION_DELAY_1_MS);
      setTimeout(() => injectFullscreenScriptWithRetries(tabId, done), POST_MOVE_INJECTION_DELAY_2_MS);
    });
  }, WINDOW_SETTLE_MS);
}

function applyFallback(tabId, done) {
  chrome.windows.getCurrent((currentWindow) => {
    if (typeof currentWindow?.id !== "number") {
      injectFullscreenScriptWithRetries(tabId, done);
      return;
    }

    chrome.windows.update(currentWindow.id, { focused: true }, () => {
      if (chrome.runtime.lastError) {
        console.error("Erro ao focar a janela atual no fallback:", chrome.runtime.lastError);
      }
      injectFullscreenScriptWithRetries(tabId, done);
    });
  });
}

function injectFullscreenScriptWithRetries(tabId, done) {
  chrome.scripting.executeScript(
    {
      target: { tabId },
      files: ["fullscreen.js"]
    },
    () => {
      if (chrome.runtime.lastError) {
        console.error("Erro ao injetar script no YouTube:", chrome.runtime.lastError);
      }

      if (typeof done === "function") {
        done();
      }
    }
  );
}

function forceNativeFullscreenWithDebugger(tabId, onDone) {
  const target = { tabId };

  chrome.debugger.attach(target, DEBUGGER_PROTOCOL_VERSION, () => {
    if (chrome.runtime.lastError) {
      console.warn("Debugger indisponivel para fallback:", chrome.runtime.lastError.message);
      onDone();
      return;
    }

    runDebuggerCommand(target, "Page.bringToFront", {}, () => {
      isPlayerFullscreenWithDebugger(target, (alreadyFullscreen) => {
        if (alreadyFullscreen) {
          detachDebuggerTarget(target, onDone);
          return;
        }

        runDebuggerCommand(
          target,
          "Input.dispatchKeyEvent",
          {
            type: "keyDown",
            key: "f",
            code: "KeyF",
            windowsVirtualKeyCode: 70,
            nativeVirtualKeyCode: 70,
            text: "f",
            unmodifiedText: "f"
          },
          () => {
            runDebuggerCommand(
              target,
              "Input.dispatchKeyEvent",
              {
                type: "keyUp",
                key: "f",
                code: "KeyF",
                windowsVirtualKeyCode: 70,
                nativeVirtualKeyCode: 70
              },
              () => {
                detachDebuggerTarget(target, onDone);
              }
            );
          }
        );
      });
    });
  });
}

function isPlayerFullscreenWithDebugger(target, callback) {
  const expression = `
    (() => {
      const player = document.querySelector('#movie_player') || document.querySelector('.html5-video-player');
      return Boolean(document.fullscreenElement) || Boolean(player && player.classList.contains('ytp-fullscreen'));
    })()
  `;

  chrome.debugger.sendCommand(
    target,
    "Runtime.evaluate",
    {
      expression,
      returnByValue: true
    },
    (result) => {
      if (chrome.runtime.lastError) {
        console.warn("Nao foi possivel ler estado de fullscreen via debugger:", chrome.runtime.lastError.message);
        callback(false);
        return;
      }

      callback(Boolean(result?.result?.value));
    }
  );
}

function runDebuggerCommand(target, method, params, callback) {
  chrome.debugger.sendCommand(target, method, params, () => {
    if (chrome.runtime.lastError) {
      console.warn(`Debugger command falhou (${method}):`, chrome.runtime.lastError.message);
    }
    callback();
  });
}

function detachDebuggerTarget(target, callback) {
  chrome.debugger.detach(target, () => {
    if (chrome.runtime.lastError) {
      console.warn("Falha ao liberar debugger:", chrome.runtime.lastError.message);
    }
    callback();
  });
}

function createOnceCallback(callback) {
  if (typeof callback !== "function") {
    return () => {};
  }

  let called = false;
  return () => {
    if (called) {
      return;
    }

    called = true;
    callback();
  };
}

function findDisplayByPoint(displays, point) {
  return (
    displays.find((display) => {
      const bounds = display.bounds;
      const withinX = point.x >= bounds.left && point.x < bounds.left + bounds.width;
      const withinY = point.y >= bounds.top && point.y < bounds.top + bounds.height;
      return withinX && withinY;
    }) || null
  );
}

function pickTargetDisplay(displays, sourceDisplayId) {
  const alternatives = displays.filter((display) => display.id !== sourceDisplayId);
  if (!alternatives.length) {
    return null;
  }

  const nonPrimary = alternatives.find((display) => display.isPrimary === false);
  return nonPrimary || alternatives[0];
}

function getWindowBounds(windowInfo) {
  return {
    left: typeof windowInfo.left === "number" ? windowInfo.left : 0,
    top: typeof windowInfo.top === "number" ? windowInfo.top : 0,
    width: typeof windowInfo.width === "number" && windowInfo.width > 0 ? windowInfo.width : 1280,
    height: typeof windowInfo.height === "number" && windowInfo.height > 0 ? windowInfo.height : 720
  };
}

function getWindowCenter(bounds) {
  return {
    x: bounds.left + Math.floor(bounds.width / 2),
    y: bounds.top + Math.floor(bounds.height / 2)
  };
}

function getPresentations(callback) {
  chrome.storage.local.get(PRESENTATIONS_STORAGE_KEY, (result) => {
    if (chrome.runtime.lastError) {
      console.warn("Nao foi possivel ler as apresentacoes:", chrome.runtime.lastError.message);
      callback({});
      return;
    }

    const presentations = result?.[PRESENTATIONS_STORAGE_KEY];
    callback(presentations && typeof presentations === "object" ? presentations : {});
  });
}

function savePresentations(presentations, callback = () => {}) {
  chrome.storage.local.set({ [PRESENTATIONS_STORAGE_KEY]: presentations }, () => {
    if (chrome.runtime.lastError) {
      console.warn("Nao foi possivel salvar as apresentacoes:", chrome.runtime.lastError.message);
    }
    callback();
  });
}

function trackPresentation(tabId, windowId) {
  getPresentations((presentations) => {
    presentations[String(tabId)] = {
      tabId,
      windowId,
      finished: false,
      createdAt: Date.now()
    };
    savePresentations(presentations);
  });
}

function markPresentationFinished(tabId, callback) {
  getPresentations((presentations) => {
    const key = String(tabId);
    const presentation = presentations[key];

    if (!presentation) {
      callback(null);
      return;
    }

    presentation.finished = true;
    presentation.finishedAt = Date.now();
    savePresentations(presentations, () => callback(presentation));
  });
}

function removePresentationsWhere(predicate) {
  getPresentations((presentations) => {
    let changed = false;

    Object.entries(presentations).forEach(([key, presentation]) => {
      if (predicate(presentation)) {
        delete presentations[key];
        changed = true;
      }
    });

    if (changed) {
      savePresentations(presentations);
    }
  });
}

function closePresentation(presentation, callback) {
  chrome.windows.get(presentation.windowId, { populate: true }, (windowInfo) => {
    if (chrome.runtime.lastError || !windowInfo) {
      removePresentationsWhere((item) => item.tabId === presentation.tabId);
      callback(false);
      return;
    }

    const tabs = Array.isArray(windowInfo.tabs) ? windowInfo.tabs : [];
    const onlyPresentationTab =
      tabs.length === 1 && tabs[0]?.id === presentation.tabId;
    const finish = () => {
      const failed = Boolean(chrome.runtime.lastError);
      if (failed) {
        console.warn("Nao foi possivel fechar a apresentacao:", chrome.runtime.lastError.message);
      } else {
        removePresentationsWhere((item) => item.tabId === presentation.tabId);
      }
      callback(!failed);
    };

    if (onlyPresentationTab) {
      chrome.windows.remove(presentation.windowId, finish);
      return;
    }

    const presentationTabStillExists = tabs.some((tab) => tab?.id === presentation.tabId);
    if (!presentationTabStillExists) {
      removePresentationsWhere((item) => item.tabId === presentation.tabId);
      callback(false);
      return;
    }

    chrome.tabs.remove(presentation.tabId, finish);
  });
}

function closeFinishedPresentations(callback) {
  getPresentations((presentations) => {
    const finished = Object.values(presentations).filter((presentation) => presentation.finished);

    if (!finished.length) {
      callback(0);
      return;
    }

    let closed = 0;
    const closeNext = (index) => {
      if (index >= finished.length) {
        callback(closed);
        return;
      }

      closePresentation(finished[index], (didClose) => {
        if (didClose) {
          closed += 1;
        }
        closeNext(index + 1);
      });
    };

    closeNext(0);
  });
}

chrome.tabs.onRemoved.addListener((tabId) => {
  removePresentationsWhere((presentation) => presentation.tabId === tabId);
});

chrome.windows.onRemoved.addListener((windowId) => {
  removePresentationsWhere((presentation) => presentation.windowId === windowId);
});
