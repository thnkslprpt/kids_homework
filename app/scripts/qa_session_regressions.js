#!/usr/bin/env node

const assert = require("node:assert/strict");
const vm = require("node:vm");
const { test } = require("node:test");
const { loadAppContext } = require("./qa_question_generation.js");

function sessionContext() {
  require("./qa_seeded_random.js").installSeededRandom("2026-08-12");
  const context = loadAppContext();
  vm.runInContext(`
    state.questions = buildSessionQuestions(5, 3, {
      selectedCategories: ["math"], userId: "guest",
    });
    state.currentUserId = "guest";
    state.totalQuestions = 5;
    state.sessionStartedAt = new Date();
    elements.quizScreen.hidden = false;
  `, context);
  return context;
}

test("reviewing completed work cannot create a resumable checkpoint", () => {
  const context = sessionContext();
  vm.runInContext(`
    state.currentIndex = 5;
    state.answeredCount = 5;
    state.viewIndex = 4;
  `, context);
  assert.equal(context.buildActiveSessionCheckpoint(), null);
});

test("a checkpoint preserves a bounded unsubmitted answer without grading it", () => {
  const context = sessionContext();
  vm.runInContext('state.questions[0] = createMathInputQuestion(3); state.pendingAnswer = { index: 0, value: "12.5", tokens: [] }', context);
  const saved = JSON.parse(JSON.stringify(context.buildActiveSessionCheckpoint()));
  assert.deepEqual(saved.state.pendingAnswer, { index: 0, value: "12.5", tokens: [] });
  assert.equal(saved.state.answeredCount, 0);
  assert.equal(context.isValidActiveSessionCheckpoint(saved), true);
  saved.state.pendingAnswer.tokens = ["x".repeat(10001)];
  assert.equal(context.isValidActiveSessionCheckpoint(saved), false);
});

test("older checkpoints remain valid without draft fields", () => {
  const context = sessionContext();
  const saved = JSON.parse(JSON.stringify(context.buildActiveSessionCheckpoint()));
  delete saved.state.pendingAnswer;
  delete saved.state.speedRound.pendingAnswer;
  assert.equal(context.isValidActiveSessionCheckpoint(saved), true);
});

test("new Math and Algebra sessions fill every slot without the retired activity", () => {
  const context = sessionContext();
  for (const category of ["math", "algebra"]) {
    for (const difficulty of [3, 5, 7, 9]) {
      const questions = context.buildSessionQuestions(30, difficulty, {
        selectedCategories: [category], minDifficulty: difficulty, userId: "guest",
      });
      assert.equal(questions.length, 30);
      assert.ok(questions.every((question) => question.interactive?.layout !== "equation-balance"));
      assert.equal(context.validateHomeworkQuestionList(questions).length, 0);
    }
  }
});

test("saved sessions skip the retired activity and keep the remaining progress aligned", () => {
  const context = sessionContext();
  const inputQuestion = context.createMathInputQuestion(3);
  const retiredQuestion = { mode: "interactive", interactive: { layout: "equation-balance" } };
  const saved = JSON.parse(JSON.stringify(context.buildActiveSessionCheckpoint()));
  Object.assign(saved.state, {
    questions: [inputQuestion, retiredQuestion, inputQuestion, retiredQuestion, inputQuestion],
    currentIndex: 3,
    viewIndex: 1,
    answeredCount: 3,
    correctCount: 2,
    answerResults: [true, true, false],
    answerSelections: [{ value: "1" }, { tokens: ["old moves"] }, { value: "2" }],
    sessionRecords: [{ questionNumber: 1 }, { questionNumber: 2 }, { questionNumber: 3 }],
    hintsUsed: [1, 2, 3, 4, 0],
    pendingAnswer: { index: 3, value: "", tokens: ["x".repeat(1500)] },
    feedbackMessage: "Feedback for the retired question",
    feedbackTone: "error",
  });

  const storageKey = vm.runInContext("ACTIVE_SESSION_CHECKPOINT_KEY", context);
  const load = () => {
    context.localStorage.setItem(storageKey, JSON.stringify(saved));
    return JSON.parse(JSON.stringify(context.loadActiveSessionCheckpoint())).state;
  };
  const resumed = load();
  assert.equal(resumed.totalQuestions, 3);
  assert.equal(resumed.currentIndex, 2);
  assert.equal(resumed.viewIndex, 1);
  assert.equal(resumed.answeredCount, 2);
  assert.equal(resumed.correctCount, 1);
  assert.deepEqual(resumed.answerResults, [true, false]);
  assert.deepEqual(resumed.answerSelections, [{ value: "1" }, { value: "2" }]);
  assert.deepEqual(resumed.sessionRecords.map((record) => record.questionNumber), [1, 2]);
  assert.deepEqual(resumed.hintsUsed, [1, 3, 0]);
  assert.equal(resumed.pendingAnswer, null);
  assert.equal(resumed.feedbackMessage, "");
  assert.ok(resumed.questions.every((question) => question.mode === "input"));

  saved.state.questions.splice(3, 2, inputQuestion, retiredQuestion);
  saved.state.pendingAnswer = { index: 3, value: "12.5", tokens: [] };
  assert.deepEqual(load().pendingAnswer, { index: 2, value: "12.5", tokens: [] });
});

test("resuming a session whose last question was retired completes the main round", async () => {
  const context = sessionContext();
  vm.runInContext(`
    state.questions = Array.from({ length: 5 }, () => createMathInputQuestion(3));
    state.questions[4] = { mode: "interactive", interactive: { layout: "equation-balance" } };
    state.currentIndex = state.viewIndex = state.answeredCount = state.correctCount = 4;
    state.answerResults = [true, true, true, true];
    state.answerSelections = state.answerResults.map(() => ({ value: "1" }));
    state.sessionRecords = state.answerResults.map((_, index) => ({ questionNumber: index + 1 }));
    localStorage.setItem(ACTIVE_SESSION_CHECKPOINT_KEY, JSON.stringify(buildActiveSessionCheckpoint()));
    renderUserSelector = updateStartControlsForCurrentUser = switchScreen = () => {};
    completeActiveRound = () => { state.currentRound = "results"; };
  `, context);

  assert.equal(await context.restoreActiveSessionCheckpoint(), true);
  assert.equal(context.HOMEWORK_TEST_API.state.currentRound, "results");
  assert.equal(context.HOMEWORK_TEST_API.state.currentIndex, 4);
  assert.equal(context.HOMEWORK_TEST_API.state.totalQuestions, 4);
});

test("review navigation restarts timing when the unanswered question is revisited", () => {
  const context = sessionContext();
  vm.runInContext(`
    state.currentIndex = 1;
    state.viewIndex = 1;
    state.questionStartedAt = 1;
    state.timingQuestionIndex = 1;
    renderCurrentQuestion = () => {};
    showPreviousQuizQuestion();
  `, context);
  assert.equal(context.HOMEWORK_TEST_API.state.timingQuestionIndex, -1);
});
