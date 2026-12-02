let listeningAudio = null;

function stopHebrewListening() {
  if (!listeningAudio) return;
  listeningAudio.pause();
  listeningAudio = null;
}

window.addEventListener("pagehide", () => listeningAudio?.pause());

function renderHebrewListening(question, readOnly) {
  const item = HEBREW_LISTENING_ITEMS.find((entry) => entry.id === question.listeningId);
  const panel = elements.questionVisual;
  panel.hidden = false;

  const play = document.createElement("button");
  play.type = "button";
  play.className = "primary-button listening-play";
  play.textContent = readOnly ? "Listen again" : "Listen";
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  status.className = "listening-status";
  const replace = document.createElement("button");
  replace.type = "button";
  replace.className = "secondary-button";
  replace.textContent = "Try a written question";
  replace.hidden = true;
  panel.append(play, status, replace);

  const audio = document.createElement("audio");
  panel.appendChild(audio);
  listeningAudio = audio;
  function reportFailure() {
    if (listeningAudio !== audio) return;
    status.textContent = "The audio couldn’t play.";
    play.textContent = "Retry audio";
    replace.hidden = readOnly;
  }

  replace.addEventListener("click", () => {
    const round = getActiveRoundState();
    if (round.questions[round.viewIndex] !== question || isCurrentAnswerLocked(round)) return;
    const banks = getSessionHebrewBanksForUser(state.currentUserId);
    const entry = drawHebrewEntry(createPool(banks.questionBank), question.difficulty);
    round.questions[round.viewIndex] = withQuestionCategory(createHebrewChoiceQuestion(entry, banks.meanings), "hebrew");
    round.questionStartedAt = Date.now();
    renderCurrentQuestion();
    saveActiveSessionCheckpoint();
  });

  if (!item) {
    reportFailure();
    play.hidden = true;
    return;
  }
  audio.preload = "auto";
  audio.addEventListener("error", reportFailure);
  audio.addEventListener("playing", () => {
    if (listeningAudio !== audio) return;
    play.textContent = "Listen again";
    status.textContent = "Playing Hebrew…";
    replace.hidden = true;
  });
  audio.addEventListener("ended", () => { status.textContent = ""; });
  audio.src = item.audioPath;
  play.addEventListener("click", async () => {
    try {
      if (audio.error) audio.load();
      audio.currentTime = 0;
      await audio.play();
    } catch (error) {
      if (error.name !== "AbortError") reportFailure();
    }
  });
}
