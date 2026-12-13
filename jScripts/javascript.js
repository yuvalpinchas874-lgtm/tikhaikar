/**
 * Project: TikHaIkar
 * Client: Focus Learning Center
 * Course: Web Programming 3 - HIT
 * Description: Client-side logic for the interactive detective-comic learning experience,
 *              integrated with SCORM 1.2 for Moodle LMS.
 *
 * File layout:
 *   1. Configuration (quiz definitions, storage keys)
 *   2. Generic helpers (storage, DOM, name parsing)
 *   3. ScormManager (LMS communication)
 *   4. NameManager (personalization + optional name modal)
 *   5. Open-answer validation (word count + concept detection)
 *   6. Page initialization
 *   7. Stage 5 practice quiz (#mission-04)
 *   8. Stage 6 final assessment (#mission-05): grading + score report
 *   9. UI helpers (feedback alerts, navigation, toolbox, investigation board, evidence carousel, option highlighting)
 */

/* ==========================================================================
   1. Configuration
   ========================================================================== */
const STORAGE_KEYS = {
    MANUAL_NAME: "tikHaIkar_manualFirstName",
    PROMPT_DISMISSED: "tikHaIkar_namePromptDismissed",
    OPEN_DRAFT: "tikHaIkar_openAnswerDraft"
};

const PASSING_SCORE = 60;
const MAX_TOTAL_SCORE = 100;
const MIN_OPEN_WORDS = 15;
const MIN_CONCEPTS_REQUIRED = 2;

/** Stage 5 (practice, not graded): one single-choice question about a good title. */
const PRACTICE_QUIZ_CONFIG = {
    inputName: "case-001-title",
    correctValue: "option2",
    interactionId: "practice_title",
    feedbackByValue: {
        option2: {
            type: "success",
            html: "🎯 <strong>בדיוק! זו התשובה הנכונה.</strong> הכותרת מייצגת את הרעיון המרכזי של הפסקה כולה — הקמת פינת הספרים ועידוד הקריאה."
        },
        option1: {
            type: "danger",
            html: "🔍 <strong>לא מדויק:</strong> הכנת השלטים על ידי מועצת התלמידים היא רק פרט תומך אחד, ולא הרעיון המרכזי של הפסקה כולה. עוד ניסיון?"
        },
        option3: {
            type: "danger",
            html: "🔍 <strong>לא מדויק:</strong> זוהי כותרת כללית ורחבה מדי. הפסקה עוסקת ביוזמה מסוימת בבית הספר ולא בספרים באופן כללי. עוד ניסיון?"
        }
    }
};

/** Stage 6 (graded): Q1 single choice (50 pts), Q2 multiple choice (50 pts), Q3 open (threshold only). */
const FINAL_QUIZ_CONFIG = {
    mainIdea: {
        title: "שאלה 1: הרעיון המרכזי",
        inputName: "q1-main-idea",
        correctValue: "ans1",
        maxScore: 50,
        interactionId: "final_main_idea",
        correctExplanation: "הרעיון המרכזי מייצג את הפסקה כולה: תלמידי בית הספר מפרידים פסולת כדי לשמור על הסביבה.",
        wrongExplanation: "הרעיון המרכזי צריך לייצג את הפסקה כולה ולא פרט אחד או מסר שאינו כתוב בטקסט."
    },
    supportingDetails: {
        title: "שאלה 2: פרטים תומכים",
        inputName: "q2-details",
        correctValues: ["det1", "det2"],
        pointsPerCorrect: 25,
        penaltyPerWrong: 20,
        maxScore: 50,
        interactionId: "final_supporting_details",
        scoringExplanation: "ניקוד: 25 נקודות על כל פרט תומך נכון, והפחתה של 20 נקודות על כל פרט שגוי שסומן.",
        wrongReasonByValue: {
            det3: "הפרט עוסק בפסקה אחרת (החלפת ספרים) ולא בפסקה הנוכחית.",
            det4: "הפרט סותר את הכתוב בפסקה: המיון מתבצע בתוך בית הספר, גם בהפסקות."
        }
    },
    titleExplanation: {
        title: "שאלה 3: איך הגעת לכותרת?",
        inputName: "q3-open-answer",
        interactionId: "final_title_explanation"
    }
};

const SCORE_STATUS_LABELS = {
    correct: "✔ נכון",
    partial: "◐ נכון חלקית",
    wrong: "✖ שגוי",
    neutral: "לא נספר בציון"
};

/* ==========================================================================
   2. Generic helpers
   ========================================================================== */

/* ---- Session storage (wrapped in try/catch because it can throw in private mode) ---- */
function safeSessionGet(key) {
    try {
        return window.sessionStorage.getItem(key);
    } catch (error) {
        return null;
    }
}

function safeSessionSet(key, value) {
    try {
        window.sessionStorage.setItem(key, String(value));
        return true;
    } catch (error) {
        return false;
    }
}

function safeSessionRemove(key) {
    try {
        window.sessionStorage.removeItem(key);
        return true;
    } catch (error) {
        return false;
    }
}

/* ---- DOM helpers ---- */
function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function scrollToElement(element) {
    element.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "start"
    });
}

/** Create an element with optional class name and text (text is always set via textContent). */
function createElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

/** Read the visible answer text of a radio/checkbox option. */
function getOptionText(inputElement) {
    const textElement = inputElement.closest(".comic-option-label")?.querySelector("span");
    return textElement ? textElement.textContent.trim() : inputElement.value;
}

/**
 * Convert an option value such as "ans1" / "det3" / "option2" to the single-letter
 * identifier (a, b, c...) that SCORM 1.2 expects for "choice" interactions.
 */
function toChoiceIdentifier(optionValue) {
    const optionNumber = parseInt(String(optionValue).replace(/\D/g, ""), 10);
    return String.fromCharCode(96 + optionNumber);
}

/* ---- Name parsing & sanitization ---- */
const INVALID_NAME_PLACEHOLDERS = new Set([
    "null", "undefined", "nan", "error", "false", "true", "none", "n/a", "na",
    "unknown", "anonymous", "guest", "user", "student", "learner", "test",
    "אורח", "אורחת", "משתמש", "משתמשת", "תלמיד", "תלמידה"
]);

const EDGE_PUNCTUATION_PATTERN = /^[,.;:!?()"'״׳\-–—]+|[,.;:!?()"'״׳\-–—]+$/g;

function stripEdgePunctuation(token) {
    return token.replace(EDGE_PUNCTUATION_PATTERN, "").trim();
}

/** Strip control characters and normalize whitespace. */
function cleanRawString(value) {
    if (typeof value !== "string") return "";
    return value
        .replace(/[\u0000-\u001F\u007F]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

/** Validate a candidate name token (letters only + optional internal hyphen/apostrophe). */
function isValidNameToken(token, minLetters) {
    if (!token) return false;
    const stripped = stripEdgePunctuation(token);
    if (!stripped) return false;
    if (INVALID_NAME_PLACEHOLDERS.has(stripped.toLowerCase())) return false;
    // Reject digits or code/email punctuation
    if (/[\d@<>{}[\]\\/=+]/.test(stripped)) return false;

    // Hebrew/Latin letters only, with optional internal hyphens/apostrophes
    if (!/^[א-תa-zA-Z]+(?:['׳\-־][א-תa-zA-Z]+)*$/.test(stripped)) {
        return false;
    }

    const lettersOnly = stripped.replace(/['׳\-־]/g, "");
    return lettersOnly.length >= minLetters;
}

/**
 * Extract the first name from SCORM cmi.core.student_name.
 * Handles the SCORM 1.2 "FamilyName, FirstName [Middle]" format.
 * Rejects ambiguous multi-word strings without a comma rather than guessing.
 */
function extractScormFirstName(rawName) {
    const cleaned = cleanRawString(rawName);
    if (!cleaned) return null;
    if (INVALID_NAME_PLACEHOLDERS.has(cleaned.toLowerCase())) return null;

    const commaIndex = cleaned.indexOf(",");
    if (commaIndex !== -1) {
        const afterComma = cleaned.slice(commaIndex + 1).trim();
        if (!afterComma) return null;

        const candidate = stripEdgePunctuation(afterComma.split(/\s+/)[0]);
        return isValidNameToken(candidate, 2) ? candidate : null;
    }

    // No comma: accept only a single unambiguous token (family/first order would be a guess)
    const tokens = cleaned.split(/\s+/);
    if (tokens.length === 1) {
        const candidate = stripEdgePunctuation(tokens[0]);
        return isValidNameToken(candidate, 2) ? candidate : null;
    }

    return null;
}

/** Validate and sanitize a manually entered first name. */
function sanitizeManualFirstName(rawInput) {
    const cleaned = cleanRawString(rawInput);
    if (!cleaned) return null;
    if (INVALID_NAME_PLACEHOLDERS.has(cleaned.toLowerCase())) return null;

    // Letters only; compound first names (two tokens or hyphenated) are allowed
    const tokens = cleaned.split(/\s+/);
    if (tokens.length > 2) return null;
    for (let i = 0; i < tokens.length; i++) {
        if (!isValidNameToken(tokens[i], 1)) {
            return null;
        }
    }
    return tokens.join(" ");
}

/* ==========================================================================
   3. SCORM 1.2 Manager
   ========================================================================== */
const ScormManager = {
    isLmsConnected: false,
    hasTerminated: false,
    hasSubmitted: false,
    // Interaction ids already stored in the LMS, so a retry after a failure does not duplicate them
    recordedInteractionIds: new Set(),

    /**
     * Initialize the connection to the LMS via the pipwerks wrapper (SCORM 1.2 only).
     * Never infers LMS presence from the URL.
     */
    init: function () {
        if (!window.pipwerks || !window.pipwerks.SCORM) {
            console.warn("[SCORM] pipwerks library not detected. Running in standalone mode.");
            this.handleOfflineMode();
            return { connected: false, scormFirstName: null };
        }

        const scorm = window.pipwerks.SCORM;
        scorm.version = "1.2";
        const connected = Boolean(scorm.init());

        if (!connected) {
            console.warn("[SCORM] No LMS API found or initialization failed. Running in standalone mode.");
            this.handleOfflineMode();
            return { connected: false, scormFirstName: null };
        }

        this.isLmsConnected = true;
        console.info("[SCORM] Connected to LMS successfully (SCORM 1.2).");

        // Mark the attempt as started if it has not been attempted before
        const currentStatus = scorm.get("cmi.core.lesson_status");
        if (!currentStatus || currentStatus === "not attempted" || currentStatus === "null") {
            scorm.set("cmi.core.lesson_status", "incomplete");
            scorm.save();
        }

        // Fetch and validate the learner's first name from cmi.core.student_name
        const rawName = scorm.get("cmi.core.student_name");
        const errorCode = scorm.debug ? scorm.debug.getCode() : 0;
        console.log("[SCORM] Raw student name:", rawName, "errorCode:", errorCode);

        const scormFirstName = (errorCode === 0) ? extractScormFirstName(rawName) : null;
        return { connected: true, scormFirstName: scormFirstName };
    },

    /** Show the standalone-mode banner when no LMS connection exists. */
    handleOfflineMode: function () {
        this.isLmsConnected = false;
        const offlineBanner = document.getElementById("lms-offline-banner");
        if (offlineBanner) {
            offlineBanner.classList.remove("d-none");
        }
    },

    /**
     * Record one interaction in SCORM 1.2, verifying every LMSSetValue and LMSCommit result.
     * @param {{id: string, type: string, studentResponse: string, correctPattern: ?string, result: string}} interaction
     * @returns {boolean} true when the interaction was stored and committed
     */
    recordInteraction: function (interaction) {
        if (!this.isLmsConnected) return false;

        const scorm = window.pipwerks.SCORM;
        let interactionIndex = parseInt(scorm.get("cmi.interactions._count"), 10);
        if (isNaN(interactionIndex) || interactionIndex < 0) {
            interactionIndex = 0;
        }

        const prefix = `cmi.interactions.${interactionIndex}.`;
        const studentResponse = String(interaction.studentResponse == null ? "" : interaction.studentResponse);

        const allFieldsSet =
            scorm.set(prefix + "id", String(interaction.id)) &&
            scorm.set(prefix + "type", String(interaction.type)) &&
            scorm.set(prefix + "student_response", studentResponse) &&
            (!interaction.correctPattern || scorm.set(prefix + "correct_responses.0.pattern", String(interaction.correctPattern))) &&
            scorm.set(prefix + "result", String(interaction.result));

        if (!allFieldsSet) {
            const errorCode = scorm.debug ? scorm.debug.getCode() : -1;
            const errorInfo = scorm.debug ? scorm.debug.getInfo(errorCode) : "";
            console.error(`[SCORM] Failed setting interaction #${interactionIndex} [${interaction.id}]. Error ${errorCode}: ${errorInfo}`);
            return false;
        }

        if (!Boolean(scorm.save())) {
            console.error(`[SCORM] Failed committing interaction #${interactionIndex} [${interaction.id}].`);
            return false;
        }

        console.info(`[SCORM] Recorded interaction #${interactionIndex} [${interaction.id}]: result=${interaction.result}`);
        return true;
    },

    /**
     * Submit all final-assessment interactions, the score and the lesson status.
     * @param {{interactions: Array, totalScore: number}} payload
     */
    submitFinalInvestigation: function (payload) {
        const passed = payload.totalScore >= PASSING_SCORE;
        const status = passed ? "passed" : "failed";
        const baseResult = { offline: !this.isLmsConnected, score: payload.totalScore, passed: passed, status: status };

        if (!this.isLmsConnected) {
            this.hasSubmitted = true;
            return Object.assign({ success: true }, baseResult);
        }

        // 1. Record each interaction once (ids already stored are skipped on retry)
        for (let i = 0; i < payload.interactions.length; i++) {
            const interaction = payload.interactions[i];
            if (this.recordedInteractionIds.has(interaction.id)) continue;

            if (!this.recordInteraction(interaction)) {
                return Object.assign({ success: false, failedAt: interaction.id }, baseResult);
            }
            this.recordedInteractionIds.add(interaction.id);
        }

        // 2. Store score and lesson status, then verify the commit
        const scorm = window.pipwerks.SCORM;
        const scoreRawSet = scorm.set("cmi.core.score.raw", String(payload.totalScore));
        const scoreMinSet = scorm.set("cmi.core.score.min", "0");
        const scoreMaxSet = scorm.set("cmi.core.score.max", String(MAX_TOTAL_SCORE));
        const lessonStatusSet = scorm.set("cmi.core.lesson_status", status);
        const committed = Boolean(scorm.save());

        if (!scoreRawSet || !scoreMinSet || !scoreMaxSet || !lessonStatusSet || !committed) {
            console.error("[SCORM] Failed saving score or lesson_status.");
            return Object.assign({ success: false, failedAt: "score_status" }, baseResult);
        }

        this.hasSubmitted = true;
        console.info(`[SCORM] Final grade submitted and confirmed: ${payload.totalScore}, status: ${status}`);
        return Object.assign({ success: true }, baseResult);
    },

    /** Terminate the session safely, once, on page exit. */
    terminate: function () {
        if (this.isLmsConnected && !this.hasTerminated) {
            this.hasTerminated = true;
            window.pipwerks.SCORM.save();
            window.pipwerks.SCORM.quit();
            console.info("[SCORM] Connection terminated safely.");
        }
    }
};

/* ==========================================================================
   4. Name personalization & optional modal
   ========================================================================== */
const NameManager = {
    source: "none", // "scorm" | "manual" | "none"
    firstName: null,
    lastTriggerElement: null,
    modalInstance: null,
    latestScoreResult: null,
    pendingClose: false,

    init: function (scormResult) {
        if (scormResult.connected && scormResult.scormFirstName) {
            this.source = "scorm";
            this.firstName = scormResult.scormFirstName;
            this.updateUI();
            return;
        }

        // No reliable LMS name: fall back to a name saved earlier in this session
        const savedManualName = sanitizeManualFirstName(safeSessionGet(STORAGE_KEYS.MANUAL_NAME));
        const promptDismissed = safeSessionGet(STORAGE_KEYS.PROMPT_DISMISSED) === "true";

        if (savedManualName) {
            this.source = "manual";
            this.firstName = savedManualName;
        } else {
            this.source = "none";
            this.firstName = null;
            safeSessionRemove(STORAGE_KEYS.MANUAL_NAME);
        }

        this.setupModalListeners();
        this.updateUI();

        // Open the modal automatically on the first visit when no name is available
        if (!this.firstName && !promptDismissed) {
            this.openModal(document.getElementById("btn-manage-name"));
        }
    },

    /** Apply a chosen name (or none), persist the choice and close the modal. */
    applyName: function (cleanedName) {
        this.source = cleanedName ? "manual" : "none";
        this.firstName = cleanedName || null;
        if (cleanedName) {
            safeSessionSet(STORAGE_KEYS.MANUAL_NAME, cleanedName);
        } else {
            safeSessionRemove(STORAGE_KEYS.MANUAL_NAME);
        }
        safeSessionSet(STORAGE_KEYS.PROMPT_DISMISSED, "true");
        this.updateUI();
        this.closeModal();
    },

    setupModalListeners: function () {
        const modalElement = document.getElementById("name-modal");
        const form = document.getElementById("name-modal-form");
        const nameInput = document.getElementById("manual-name-input");
        const continueButton = document.getElementById("btn-continue-no-name");
        const manageButton = document.getElementById("btn-manage-name");

        if (!modalElement) return;

        if (manageButton) {
            manageButton.addEventListener("click", () => this.openModal(manageButton));
        }

        if (form) {
            form.addEventListener("submit", (event) => {
                event.preventDefault();
                this.applyName(sanitizeManualFirstName(nameInput ? nameInput.value : ""));
            });
        }

        if (continueButton) {
            continueButton.addEventListener("click", () => this.applyName(null));
        }

        modalElement.addEventListener("shown.bs.modal", () => {
            if (this.pendingClose) {
                this.pendingClose = false;
                if (this.modalInstance) this.modalInstance.hide();
                return;
            }
            if (nameInput) {
                nameInput.focus();
                if (nameInput.value) {
                    nameInput.select();
                }
            }
        });

        modalElement.addEventListener("hidden.bs.modal", () => {
            this.pendingClose = false;
            safeSessionSet(STORAGE_KEYS.PROMPT_DISMISSED, "true");
            // Return focus to the element that opened the modal (WCAG focus management)
            const target = this.lastTriggerElement;
            if (target && !target.classList.contains("d-none") && typeof target.focus === "function") {
                target.focus();
            } else {
                const fallback = document.getElementById("hero-title");
                if (fallback) fallback.focus();
            }
        });
    },

    openModal: function (triggerElement) {
        const modalElement = document.getElementById("name-modal");
        const nameInput = document.getElementById("manual-name-input");
        if (!modalElement || !window.bootstrap || !window.bootstrap.Modal) return;

        this.pendingClose = false;
        this.lastTriggerElement = triggerElement || document.getElementById("btn-manage-name");
        if (nameInput) {
            nameInput.value = (this.source === "manual" && this.firstName) ? this.firstName : "";
        }

        this.modalInstance = window.bootstrap.Modal.getOrCreateInstance(modalElement);
        this.modalInstance.show();
    },

    closeModal: function () {
        if (this.modalInstance) {
            // Closing while Bootstrap is mid-transition is ignored, so defer it until "shown"
            if (this.modalInstance._isTransitioning) {
                this.pendingClose = true;
            }
            this.modalInstance.hide();
        }
    },

    /** Render the learner's first name safely (textContent) in the greeting and transitions. */
    updateUI: function () {
        const heroGreeting = document.getElementById("hero-greeting");
        if (heroGreeting) {
            heroGreeting.textContent = this.firstName
                ? `היי ${this.firstName}, טוב שהגעת!`
                : "היי, טוב שהגעת!";
        }

        const missionFiveTransition = document.getElementById("mission-05-transition");
        if (missionFiveTransition) {
            missionFiveTransition.textContent = this.firstName
                ? `הגיע הזמן לחקירה עצמאית, ${this.firstName} — הנה התיק המסכם:`
                : "הגיע הזמן לחקירה עצמאית — הנה התיק המסכם:";
        }

        const manageButton = document.getElementById("btn-manage-name");
        if (manageButton) {
            if (this.source === "scorm") {
                manageButton.classList.add("d-none");
            } else {
                manageButton.classList.remove("d-none");
                manageButton.textContent = this.firstName ? "עריכת שם" : "הוספת שם";
            }
        }

        // Refresh the score report headline if it is already displayed
        if (this.latestScoreResult) {
            renderFinalSummaryTexts(this.latestScoreResult);
        }
    }
};

/* ==========================================================================
   5. Open-question validation (word count & Hebrew concept detection)
   ========================================================================== */

/** Count meaningful words, ignoring extra spaces and standalone punctuation. */
function countWords(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed) return 0;

    return trimmed
        .split(/\s+/)
        .filter((token) => /[א-תa-zA-Z0-9]/.test(token))
        .length;
}

/** Strip niqqud/cantillation marks and quote characters before concept matching. */
function normalizeHebrewForConcepts(text) {
    return String(text || "")
        .replace(/[֑-ׇ]/g, "")
        .replace(/["'״׳]/g, "");
}

const HEBREW_BOUNDARY_START = "(?:^|[^\\u05D0-\\u05EAa-zA-Z0-9])";
const HEBREW_BOUNDARY_END = "(?=$|[^\\u05D0-\\u05EAa-zA-Z0-9])";
const HEBREW_PREFIX = "(?:[בוהכלמש]{1,4}[-־]?)?";

/** Build a whole-word Hebrew regex (with optional one-letter prefixes) around the given alternatives. */
function buildConceptPattern(alternatives) {
    return new RegExp(`${HEBREW_BOUNDARY_START}${HEBREW_PREFIX}(?:${alternatives})${HEBREW_BOUNDARY_END}`);
}

const CONCEPT_PATTERNS = [
    { label: "פסקה", pattern: buildConceptPattern("פסקה|פסקאות|פסקת") },
    { label: "רעיון מרכזי", pattern: buildConceptPattern("(?:רעיון|רעיונות)[\\s\\-־]+ה?מרכז(?:י|יים|ית|יות)") },
    { label: "פרט תומך", pattern: buildConceptPattern("(?:פרט|פרטים)[\\s\\-־]+(?:ה?תומך|ה?תומכים|ה?תומכת|ה?תומכות)") },
    { label: "כותרת", pattern: buildConceptPattern("כותרת|כותרות|כותרתה|כותרתו|כותרתם|כותרתן") }
];

/**
 * Evaluate the open answer against the minimum word count and distinct concept thresholds.
 * Only checks threshold criteria (never asserts content correctness).
 */
function evaluateOpenAnswerThresholds(rawText) {
    const wordCount = countWords(rawText);
    const normalizedText = normalizeHebrewForConcepts(rawText);

    const matchedConcepts = CONCEPT_PATTERNS
        .filter((concept) => concept.pattern.test(normalizedText))
        .map((concept) => concept.label);

    const hasEnoughWords = wordCount >= MIN_OPEN_WORDS;
    const hasEnoughConcepts = matchedConcepts.length >= MIN_CONCEPTS_REQUIRED;

    return {
        wordCount: wordCount,
        matchedConcepts: matchedConcepts,
        conceptCount: matchedConcepts.length,
        hasEnoughWords: hasEnoughWords,
        hasEnoughConcepts: hasEnoughConcepts,
        isValid: hasEnoughWords && hasEnoughConcepts
    };
}

/** Build the user-facing messages explaining which thresholds are not met yet. */
function buildOpenThresholdMessages(evaluation) {
    const messages = [];

    if (!evaluation.hasEnoughWords) {
        if (evaluation.wordCount === 0) {
            messages.push("טרם נכתבה תשובה. נדרשות לפחות 15 מילים — כדאי לכתוב הסבר על הדרך לבחירת הכותרת.");
        } else if (evaluation.wordCount === 1) {
            messages.push("בתשובה יש כרגע מילה אחת. נדרשות לפחות 15 — כדאי להרחיב את ההסבר על הדרך לבחירת הכותרת.");
        } else {
            messages.push(`בתשובה יש כרגע ${evaluation.wordCount} מילים. נדרשות לפחות 15 — כדאי להרחיב את ההסבר על הדרך לבחירת הכותרת.`);
        }
    }

    if (!evaluation.hasEnoughConcepts) {
        if (evaluation.conceptCount === 0) {
            messages.push("לא זוהו מושגים מהרשימה (פסקה, רעיון מרכזי, פרט תומך, כותרת). יש לשלב לפחות שני מושגים שונים.");
        } else {
            messages.push("זוהה מושג אחד מהרשימה. יש לשלב לפחות מושג נוסף ושונה.");
        }
    }

    return messages;
}

/** Render threshold feedback into the open-question feedback container (a live region). */
function renderOpenThresholdFeedback(feedbackContainer, evaluation) {
    if (!feedbackContainer) return;

    feedbackContainer.innerHTML = "";
    const alertBox = createElement("div", evaluation.isValid ? "alert alert-info mb-0" : "alert alert-warning mb-0");

    if (evaluation.isValid) {
        alertBox.textContent = "התשובה עומדת בתנאי האורך והשימוש במושגים.";
    } else {
        const messages = buildOpenThresholdMessages(evaluation);
        if (messages.length === 1) {
            alertBox.textContent = messages[0];
        } else {
            const list = createElement("ul", "mb-0 pe-3");
            messages.forEach((message) => list.appendChild(createElement("li", "", message)));
            alertBox.appendChild(list);
        }
    }

    feedbackContainer.appendChild(alertBox);
    feedbackContainer.classList.remove("d-none");
}

/* ==========================================================================
   6. Page initialization
   ========================================================================== */
document.addEventListener("DOMContentLoaded", function () {
    const scormResult = ScormManager.init();
    NameManager.init(scormResult);

    initNavigationScroll();
    initActiveNavHighlight();
    initToolbox();
    initInvestigationBoard();
    initEvidenceCarousel();
    initAnswerSelectionListeners();
    initMission04Practice();
    initMission05Investigation();

    console.log("TikHaIkar initialized successfully.");
});

// "pagehide" covers mobile browsers where "beforeunload" is not fired; terminate() runs only once
window.addEventListener("beforeunload", () => ScormManager.terminate());
window.addEventListener("pagehide", () => ScormManager.terminate());

/* ==========================================================================
   7. Stage 5 (#mission-04): practice quiz (not part of the final grade)
   ========================================================================== */
function initMission04Practice() {
    const checkButton = document.getElementById("btn-check-title");
    const feedbackBox = document.getElementById("practice-title-feedback");
    if (!checkButton || !feedbackBox) return;

    const config = PRACTICE_QUIZ_CONFIG;

    checkButton.addEventListener("click", function () {
        const selectedInput = document.querySelector(`input[name="${config.inputName}"]:checked`);

        if (!selectedInput) {
            showFeedback(feedbackBox, "warning", "כדאי לבחור כותרת מתוך האפשרויות לפני הבדיקה.");
            return;
        }

        const isCorrect = selectedInput.value === config.correctValue;
        const feedback = config.feedbackByValue[selectedInput.value];
        showFeedback(feedbackBox, feedback.type, feedback.html);

        ScormManager.recordInteraction({
            id: config.interactionId,
            type: "choice",
            studentResponse: toChoiceIdentifier(selectedInput.value),
            correctPattern: toChoiceIdentifier(config.correctValue),
            result: isCorrect ? "correct" : "wrong"
        });
    });
}

/* ==========================================================================
   8. Stage 6 (#mission-05): final assessment (grading + score report)
   ========================================================================== */

/**
 * Grade question 1 (single choice).
 * @returns a "graded question" object consumed by renderScoreBreakdown()
 */
function gradeMainIdeaQuestion(selectedInput) {
    const config = FINAL_QUIZ_CONFIG.mainIdea;
    const isCorrect = selectedInput.value === config.correctValue;
    const correctInput = document.querySelector(`input[name="${config.inputName}"][value="${config.correctValue}"]`);

    const details = [{ label: "התשובה שבחרת", lines: [getOptionText(selectedInput)] }];
    if (!isCorrect) {
        details.push({ label: "התשובה הנכונה", lines: [getOptionText(correctInput)] });
    }

    return {
        title: config.title,
        score: isCorrect ? config.maxScore : 0,
        maxScore: config.maxScore,
        status: isCorrect ? "correct" : "wrong",
        details: details,
        explanation: isCorrect ? config.correctExplanation : config.wrongExplanation
    };
}

/**
 * Grade question 2 (multiple choice with partial credit).
 * Score = correct * pointsPerCorrect - wrong * penaltyPerWrong, never below 0.
 */
function gradeSupportingDetailsQuestion(checkedInputs) {
    const config = FINAL_QUIZ_CONFIG.supportingDetails;
    const checkedValues = checkedInputs.map((input) => input.value);

    const selectedCorrect = checkedInputs.filter((input) => config.correctValues.includes(input.value));
    const selectedWrong = checkedInputs.filter((input) => !config.correctValues.includes(input.value));
    const missedCorrectValues = config.correctValues.filter((value) => !checkedValues.includes(value));

    const rawScore = selectedCorrect.length * config.pointsPerCorrect - selectedWrong.length * config.penaltyPerWrong;
    const score = Math.min(config.maxScore, Math.max(0, rawScore));

    let status = "wrong";
    if (score === config.maxScore) status = "correct";
    else if (score > 0) status = "partial";

    const details = [];
    if (selectedCorrect.length > 0) {
        details.push({ label: "פרטים נכונים שסימנת", lines: selectedCorrect.map(getOptionText) });
    }
    if (selectedWrong.length > 0) {
        details.push({
            label: "פרטים שגויים שסימנת",
            lines: selectedWrong.map((input) => `${getOptionText(input)} — ${config.wrongReasonByValue[input.value] || ""}`.trim())
        });
    }
    if (missedCorrectValues.length > 0) {
        details.push({
            label: "פרטים נכונים שלא סימנת",
            lines: missedCorrectValues.map((value) => {
                const input = document.querySelector(`input[name="${config.inputName}"][value="${value}"]`);
                return getOptionText(input);
            })
        });
    }

    return {
        title: config.title,
        score: score,
        maxScore: config.maxScore,
        status: status,
        details: details,
        explanation: config.scoringExplanation
    };
}

/** Describe question 3 (open answer): it is checked against thresholds only and has no score. */
function describeOpenAnswerQuestion(evaluation) {
    const conceptsText = evaluation.matchedConcepts.length > 0
        ? evaluation.matchedConcepts.join(", ")
        : "לא זוהו מושגים";

    return {
        title: FINAL_QUIZ_CONFIG.titleExplanation.title,
        score: null,
        maxScore: null,
        status: "neutral",
        details: [
            { label: "מספר המילים בתשובה", lines: [`${evaluation.wordCount} (נדרשו לפחות ${MIN_OPEN_WORDS})`] },
            { label: "מושגים שזוהו", lines: [`${conceptsText} (נדרשו לפחות ${MIN_CONCEPTS_REQUIRED})`] }
        ],
        explanation: "שאלה זו נבדקת לפי תנאי אורך ושימוש במושגים בלבד, ולכן אינה משפיעה על הציון. התשובה נשמרת במערכת הלמידה."
    };
}

function initMission05Investigation() {
    const textarea = document.getElementById("q3-open-answer");
    const wordCounter = document.getElementById("q3-word-counter");
    const checkOpenButton = document.getElementById("btn-check-open-answer");
    const openFeedback = document.getElementById("q3-feedback");
    const submitButton = document.getElementById("btn-submit-final");
    const finalFeedback = document.getElementById("final-investigation-feedback");

    // Restore the offline draft if present during the current visit
    if (textarea && !ScormManager.isLmsConnected) {
        const savedDraft = safeSessionGet(STORAGE_KEYS.OPEN_DRAFT);
        if (savedDraft !== null && savedDraft !== "") {
            textarea.value = savedDraft;
        }
    }

    function saveDraftWhenOffline() {
        if (textarea && !ScormManager.isLmsConnected) {
            safeSessionSet(STORAGE_KEYS.OPEN_DRAFT, textarea.value);
        }
    }

    function updateWordCounter() {
        if (!textarea || !wordCounter) return;
        const wordCount = countWords(textarea.value);
        wordCounter.textContent = wordCount === 1 ? "מילה אחת" : `${wordCount} מילים`;
    }

    if (textarea) {
        updateWordCounter();
        textarea.addEventListener("input", function () {
            updateWordCounter();
            saveDraftWhenOffline();
        });
    }

    if (checkOpenButton && textarea) {
        checkOpenButton.addEventListener("click", function () {
            renderOpenThresholdFeedback(openFeedback, evaluateOpenAnswerThresholds(textarea.value));
            saveDraftWhenOffline();
        });
    }

    if (!submitButton) return;

    submitButton.addEventListener("click", function () {
        if (ScormManager.hasSubmitted) return;

        const mainIdeaConfig = FINAL_QUIZ_CONFIG.mainIdea;
        const detailsConfig = FINAL_QUIZ_CONFIG.supportingDetails;
        const titleConfig = FINAL_QUIZ_CONFIG.titleExplanation;

        const selectedMainIdea = document.querySelector(`input[name="${mainIdeaConfig.inputName}"]:checked`);
        const checkedDetails = Array.from(document.querySelectorAll(`input[name="${detailsConfig.inputName}"]:checked`));
        const openAnswerText = textarea ? textarea.value.trim() : "";

        // 1. Questions 1 and 2 must be answered
        if (!selectedMainIdea || checkedDetails.length === 0) {
            showFeedback(
                finalFeedback,
                "warning",
                "🕵️‍♂️ <strong>תיק החקירה טרם הושלם:</strong> יש לענות על שאלה 1 ולסמן לפחות פרט תומך אחד בשאלה 2 לפני השליחה."
            );
            return;
        }

        // 2. Question 3 must meet the threshold conditions before the final submission
        const openAnswerEvaluation = evaluateOpenAnswerThresholds(openAnswerText);
        renderOpenThresholdFeedback(openFeedback, openAnswerEvaluation);

        if (!openAnswerEvaluation.isValid) {
            showFeedback(
                finalFeedback,
                "warning",
                "לפני השליחה הסופית יש להשלים את שאלה 3 בהתאם לתנאי האורך והמושגים המופיעים ליד השדה."
            );
            if (textarea) textarea.focus();
            return;
        }

        // Hide the previous error and lock the button while saving
        if (finalFeedback) finalFeedback.classList.add("d-none");
        submitButton.disabled = true;
        submitButton.classList.add("opacity-50");

        // 3. Grade the questions (Q1 + Q2 = 100 points; Q3 is not scored)
        const mainIdeaGrade = gradeMainIdeaQuestion(selectedMainIdea);
        const detailsGrade = gradeSupportingDetailsQuestion(checkedDetails);
        const openAnswerSummary = describeOpenAnswerQuestion(openAnswerEvaluation);
        const totalScore = Math.min(MAX_TOTAL_SCORE, Math.round(mainIdeaGrade.score + detailsGrade.score));

        saveDraftWhenOffline();

        // 4. Build one SCORM interaction per question
        const interactions = [
            {
                id: mainIdeaConfig.interactionId,
                type: "choice",
                studentResponse: toChoiceIdentifier(selectedMainIdea.value),
                correctPattern: toChoiceIdentifier(mainIdeaConfig.correctValue),
                result: mainIdeaGrade.status
            },
            {
                id: detailsConfig.interactionId,
                type: "choice",
                studentResponse: checkedDetails.map((input) => toChoiceIdentifier(input.value)).join(","),
                correctPattern: detailsConfig.correctValues.map(toChoiceIdentifier).join(","),
                result: detailsGrade.status === "correct" ? "correct" : "wrong"
            },
            {
                id: titleConfig.interactionId,
                type: "fill-in",
                studentResponse: openAnswerText,
                correctPattern: null,
                result: "neutral"
            }
        ];

        // 5. Submit to SCORM (or standalone mode) and verify success
        const submitResult = ScormManager.submitFinalInvestigation({
            interactions: interactions,
            totalScore: totalScore
        });

        if (!submitResult.success) {
            // Re-enable the button and keep all learner text so the submission can be retried
            submitButton.disabled = false;
            submitButton.classList.remove("opacity-50");

            let errorText = "השמירה למערכת הלמידה נכשלה. התשובה שלך נשמרה בשדה — אפשר לנסות לשלוח שוב.";
            if (submitResult.failedAt === titleConfig.interactionId && openAnswerText.length > 255) {
                errorText = `התשובה ארוכה מדי: הזנת ${openAnswerText.length} תווים, ואפשר להזין עד 255 תווים. אפשר לקצר מעט ולנסות לשלוח שוב.`;
            }

            showFeedback(finalFeedback, "danger", errorText);
            return;
        }

        // 6. Reveal the score report only after a confirmed save (or offline completion)
        NameManager.latestScoreResult = submitResult;
        renderScoreBreakdown([mainIdeaGrade, detailsGrade, openAnswerSummary]);
        renderFinalSummaryTexts(submitResult);

        const caseClosedPanel = document.getElementById("case-closed");
        if (caseClosedPanel) {
            caseClosedPanel.classList.remove("d-none");
            scrollToElement(caseClosedPanel);

            // Move focus to the report heading so screen-reader users hear the result
            const scoreReport = document.getElementById("score-report");
            if (scoreReport) scoreReport.focus({ preventScroll: true });
        }
    });
}

/** Build one <li> per question: title, status badge, score, details and explanation. */
function renderScoreBreakdown(gradedQuestions) {
    const list = document.getElementById("score-breakdown-list");
    if (!list) return;

    list.innerHTML = "";

    gradedQuestions.forEach((question) => {
        const item = createElement("li", "score-item");

        const header = createElement("div", "score-item-header");
        header.appendChild(createElement("h5", "score-item-title", question.title));
        header.appendChild(createElement("span", `score-status score-status--${question.status}`, SCORE_STATUS_LABELS[question.status]));
        if (question.score !== null) {
            header.appendChild(createElement("span", "score-item-points", `${question.score} מתוך ${question.maxScore}`));
        }
        item.appendChild(header);

        question.details.forEach((detail) => {
            item.appendChild(createElement("p", "score-detail-label", detail.label));
            const detailList = createElement("ul", "score-detail-list");
            detail.lines.forEach((line) => detailList.appendChild(createElement("li", "", line)));
            item.appendChild(detailList);
        });

        item.appendChild(createElement("p", "score-explanation", question.explanation));
        list.appendChild(item);
    });
}

/** Render the report headline, total score, meter and LMS save status (all via textContent). */
function renderFinalSummaryTexts(submitResult) {
    const gradeTitle = document.getElementById("final-grade-title");
    const gradeDescription = document.getElementById("final-grade-desc");
    const totalLine = document.getElementById("score-total-line");
    const meter = document.getElementById("score-meter");
    const meterFill = document.getElementById("score-meter-fill");
    const saveStatus = document.getElementById("final-save-status");
    const namePart = NameManager.firstName ? ` ${NameManager.firstName}` : "";

    if (gradeTitle) {
        gradeTitle.textContent = submitResult.passed
            ? `כל הכבוד${namePart}, התיק פוענח בהצלחה! 🏆`
            : `החקירה הושלמה${namePart} — כדאי לנסות שוב`;
    }

    if (gradeDescription) {
        gradeDescription.textContent = submitResult.passed
            ? "הצלחת לזהות את הרעיון המרכזי ולהפריד אותו מהפרטים התומכים."
            : "הציון מחושב משאלות הבחירה. כדאי לעבור שוב על ארבעת הכלים ולנסות פעם נוספת.";
    }

    if (totalLine) {
        const statusText = submitResult.passed ? "התיק פוענח (עבר)" : "נדרש תרגול נוסף (לא עבר)";
        totalLine.textContent = `ציון כולל: ${submitResult.score} מתוך ${MAX_TOTAL_SCORE} | ציון מעבר: ${PASSING_SCORE} | סטטוס: ${statusText}`;
    }

    if (meter && meterFill) {
        meter.setAttribute("aria-valuenow", String(submitResult.score));
        meter.setAttribute("aria-valuetext", `${submitResult.score} מתוך ${MAX_TOTAL_SCORE}`);
        meterFill.style.width = `${submitResult.score}%`;
        meterFill.classList.toggle("score-meter-fill--pass", submitResult.passed);
        meterFill.classList.toggle("score-meter-fill--fail", !submitResult.passed);
    }

    if (saveStatus) {
        saveStatus.classList.remove("d-none", "text-success", "text-warning");
        if (submitResult.offline) {
            saveStatus.textContent = "התשובה נשמרת לביקור הנוכחי בלבד ואינה נשלחת למערכת הלמידה.";
            saveStatus.classList.add("text-warning");
        } else {
            saveStatus.textContent = "התשובות והציון נשמרו במערכת הלמידה.";
            saveStatus.classList.add("text-success");
        }
    }
}

/* ==========================================================================
   9. UI helpers
   ========================================================================== */

/** Display a Bootstrap alert inside a live-region container (messages here are static, trusted strings). */
function showFeedback(container, type, htmlMessage) {
    if (!container) return;
    container.innerHTML = `<div class="alert alert-${type} mb-0">${htmlMessage}</div>`;
    container.classList.remove("d-none");
}

/** Smooth in-page navigation; moves focus to targets that can receive it (skip link, headings). */
function initNavigationScroll() {
    document.querySelectorAll('a[href^="#"]').forEach((link) => {
        link.addEventListener("click", function (event) {
            const targetId = this.getAttribute("href");
            if (!targetId || targetId === "#") return;

            const targetElement = document.querySelector(targetId);
            if (!targetElement) return;

            event.preventDefault();
            scrollToElement(targetElement);
            if (targetElement.hasAttribute("tabindex")) {
                targetElement.focus({ preventScroll: true });
            }
        });
    });
}

/** Mark the nav link of the section currently in view with aria-current="location". */
function initActiveNavHighlight() {
    if (!("IntersectionObserver" in window)) return;

    const navLinks = Array.from(document.querySelectorAll(".comic-nav-link"));
    const linkBySectionId = new Map();
    navLinks.forEach((link) => linkBySectionId.set(link.getAttribute("href").slice(1), link));

    const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            navLinks.forEach((link) => link.removeAttribute("aria-current"));
            const activeLink = linkBySectionId.get(entry.target.id);
            if (activeLink) activeLink.setAttribute("aria-current", "location");
        });
    }, { rootMargin: "-30% 0px -60% 0px" });

    linkBySectionId.forEach((link, sectionId) => {
        const section = document.getElementById(sectionId);
        if (section) observer.observe(section);
    });
}

/**
 * Stage 2: the detective's toolbox.
 * Every tool is a disclosure button (aria-expanded) that controls its card. Pulling a tool out of the box
 * shows its card; the cards always stay in the fixed investigation order (1-4) because they are only
 * shown or hidden, never re-ordered. Pressing a pulled tool again puts it back.
 */
function initToolbox() {
    const toolButtons = Array.from(document.querySelectorAll("[data-tool-button]"));
    const counter = document.getElementById("toolbox-counter");
    const status = document.getElementById("toolbox-status");
    const emptyMessage = document.getElementById("toolbox-empty");
    if (toolButtons.length === 0 || !counter || !status || !emptyMessage) return;

    const PULL_HINT = "לחצו לשליפה";
    const RETURN_HINT = "בחוץ · לחצו להחזרה";

    function countPulledTools() {
        return toolButtons.filter((button) => button.getAttribute("aria-expanded") === "true").length;
    }

    toolButtons.forEach((button) => {
        button.addEventListener("click", () => {
            const card = document.getElementById(button.getAttribute("aria-controls"));
            const hint = button.querySelector("[data-tool-hint]");
            const toolName = button.querySelector(".toolbox-tool-name").textContent;
            const isPulled = button.getAttribute("aria-expanded") !== "true";

            button.setAttribute("aria-expanded", String(isPulled));
            button.classList.toggle("is-pulled", isPulled);
            hint.textContent = isPulled ? RETURN_HINT : PULL_HINT;
            card.hidden = !isPulled;
            if (isPulled) {
                card.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest" });
            }

            const pulledCount = countPulledTools();
            const summary = `נשלפו ${pulledCount} מתוך ${toolButtons.length} כלים`;
            counter.textContent = summary;
            emptyMessage.hidden = pulledCount > 0;
            status.textContent = `${toolName} ${isPulled ? "נשלף מהארגז" : "הוחזר לארגז"}. ${summary}.`;
        });
    });
}

/**
 * Stage 3: investigation board (cork board with polaroid photos connected by a red string).
 * Flow: only photo 1 is developed. Clicking a developed photo stretches a red string to the next photo;
 * the next photo then has to be flipped (clicked) to reveal its step, and so on.
 * Photo states: "locked" -> "ready" (string arrived) -> "exposed" (flipped).
 * The strings are SVG paths positioned from the photos' layout boxes and re-laid out on resize.
 */
function initInvestigationBoard() {
    const board = document.getElementById("investigation-board");
    const stringsLayer = document.getElementById("board-strings");
    const statusElement = document.getElementById("board-status");
    const caseStatus = document.getElementById("board-case-status");
    if (!board || !stringsLayer || !statusElement) return;

    const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
    const polaroids = Array.from(board.querySelectorAll(".polaroid"));
    const lastStep = polaroids.length;
    // stringDrawn[i] is true once the string from photo i+1 to photo i+2 has been stretched
    const stringDrawn = new Array(lastStep - 1).fill(false);
    const strings = [];

    // ---- Build one SVG group per connection: a shadow path, the red path and two pins ----
    function createSvgElement(tagName, className) {
        const element = document.createElementNS(SVG_NAMESPACE, tagName);
        element.setAttribute("class", className);
        return element;
    }

    for (let i = 0; i < lastStep - 1; i++) {
        const group = createSvgElement("g", "board-string-group");
        const shadowPath = createSvgElement("path", "board-string-shadow");
        const redPath = createSvgElement("path", "board-string");
        const startPin = createSvgElement("circle", "board-pin");
        const endPin = createSvgElement("circle", "board-pin");
        [startPin, endPin].forEach((pin) => pin.setAttribute("r", "6"));
        [shadowPath, redPath, startPin, endPin].forEach((element) => group.appendChild(element));
        stringsLayer.appendChild(group);
        strings.push({ group, shadowPath, redPath, startPin, endPin });
    }

    // ---- Geometry ----
    function boxOf(element) {
        return { left: element.offsetLeft, top: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight };
    }

    /** Pick the string's anchor points on the facing edges of two photos (never across a photo's content). */
    function computeAnchors(fromBox, toBox) {
        const fromCenter = { x: fromBox.left + fromBox.width / 2, y: fromBox.top + fromBox.height / 2 };
        const toCenter = { x: toBox.left + toBox.width / 2, y: toBox.top + toBox.height / 2 };
        const deltaX = toCenter.x - fromCenter.x;
        const deltaY = toCenter.y - fromCenter.y;

        if (Math.abs(deltaX) > Math.abs(deltaY)) {
            const goesRight = deltaX > 0;
            return {
                isVertical: false,
                start: { x: goesRight ? fromBox.left + fromBox.width : fromBox.left, y: fromBox.top + fromBox.height * 0.4 },
                end: { x: goesRight ? toBox.left : toBox.left + toBox.width, y: toBox.top + toBox.height * 0.4 }
            };
        }

        const goesDown = deltaY > 0;
        return {
            isVertical: true,
            start: { x: fromCenter.x, y: goesDown ? fromBox.top + fromBox.height : fromBox.top },
            end: { x: toCenter.x, y: goesDown ? toBox.top : toBox.top + toBox.height }
        };
    }

    function layoutStrings() {
        stringsLayer.setAttribute("viewBox", `0 0 ${board.offsetWidth} ${board.offsetHeight}`);

        strings.forEach((string, index) => {
            const anchors = computeAnchors(boxOf(polaroids[index]), boxOf(polaroids[index + 1]));
            const middleX = (anchors.start.x + anchors.end.x) / 2;
            const middleY = (anchors.start.y + anchors.end.y) / 2;
            const distance = Math.hypot(anchors.end.x - anchors.start.x, anchors.end.y - anchors.start.y);

            // A slight sag makes the string look real instead of a ruler line
            const controlX = middleX + (anchors.isVertical ? (index % 2 === 0 ? 18 : -18) : 0);
            const controlY = middleY + (anchors.isVertical ? 0 : Math.min(28, distance * 0.1));
            const pathData = `M ${anchors.start.x} ${anchors.start.y} Q ${controlX} ${controlY} ${anchors.end.x} ${anchors.end.y}`;

            string.shadowPath.setAttribute("d", pathData);
            string.redPath.setAttribute("d", pathData);
            string.group.style.setProperty("--string-length", String(Math.ceil(string.redPath.getTotalLength()) + 2));

            string.startPin.setAttribute("cx", String(anchors.start.x));
            string.startPin.setAttribute("cy", String(anchors.start.y));
            string.endPin.setAttribute("cx", String(anchors.end.x));
            string.endPin.setAttribute("cy", String(anchors.end.y));
        });
    }

    function drawString(index) {
        const string = strings[index];
        string.group.classList.add("is-visible");
        void string.group.getBoundingClientRect(); // force a reflow so the stretch animation runs
        string.group.classList.add("is-drawn");
    }

    // ---- Photo state ----
    function getActionButton(polaroid) {
        return polaroid.querySelector("[data-polaroid-action]");
    }

    /** Update the transparent action button, its accessible name and the visual cue of one photo. */
    function refreshAction(polaroid) {
        const step = Number(polaroid.dataset.step);
        const state = polaroid.dataset.state;
        const action = getActionButton(polaroid);
        const cue = polaroid.querySelector(".polaroid-cue");
        const title = polaroid.querySelector(".polaroid-title").textContent;
        let cueText = "";

        if (state === "locked") {
            action.hidden = false;
            action.disabled = true;
            action.setAttribute("aria-label", `צעד ${step}: נעול. אפשר לפתוח אותו אחרי שחושפים את הצעד הקודם.`);
        } else if (state === "ready") {
            action.hidden = false;
            action.disabled = false;
            action.setAttribute("aria-label", `צעד ${step}: התמונה מכוסה. לחצו כדי להפוך אותה ולחשוף את הצעד.`);
            cueText = "לחצו להפיכה ↻";
        } else if (step < lastStep && !stringDrawn[step - 1]) {
            action.hidden = false;
            action.disabled = false;
            action.setAttribute("aria-label", `צעד ${step}: ${title}. לחצו כדי למתוח חוט אדום אל הצעד הבא.`);
            cueText = "לחצו למתיחת החוט";
        } else {
            action.hidden = true; // nothing left to do on this photo
        }

        cue.textContent = cueText;
        cue.hidden = cueText === "";
    }

    function setState(polaroid, state) {
        polaroid.dataset.state = state;
        polaroid.querySelector(".polaroid-front").inert = state !== "exposed";
        refreshAction(polaroid);
    }

    function announce(message) {
        statusElement.textContent = message;
    }

    function handlePolaroidAction(polaroid) {
        const step = Number(polaroid.dataset.step);
        const state = polaroid.dataset.state;

        if (state === "ready") {
            // Flip the photo to reveal the step
            setState(polaroid, "exposed");
            if (step === lastStep) {
                announce("כל הצעדים נחשפו! עכשיו בדקו: האם המשפט שניסחתם מסכם את הפסקה כולה? בחרו כן או לא.");
                const firstDecisionButton = document.getElementById("board-decision-yes");
                if (firstDecisionButton) firstDecisionButton.focus();
            } else {
                announce(`צעד ${step} נחשף. לחצו עליו כדי למתוח חוט אדום אל הצעד הבא.`);
            }
            return;
        }

        if (state === "exposed" && step < lastStep && !stringDrawn[step - 1]) {
            // Stretch the red string to the next photo, which becomes ready to be flipped
            stringDrawn[step - 1] = true;
            drawString(step - 1);
            const nextPolaroid = polaroids[step];
            setState(nextPolaroid, "ready");
            refreshAction(polaroid);
            announce(`החוט האדום נמתח אל צעד ${step + 1}. הפכו את התמונה כדי לחשוף אותו.`);
            getActionButton(nextPolaroid).focus();
        }
    }

    polaroids.forEach((polaroid) => {
        getActionButton(polaroid).addEventListener("click", () => handlePolaroidAction(polaroid));
    });

    // ---- Decision node (the last photo): "yes" closes the case, "no" sends the learner back to steps 2-4 ----
    const decisionYes = document.getElementById("board-decision-yes");
    const decisionNo = document.getElementById("board-decision-no");
    const verdict = document.getElementById("board-verdict");
    const revisitPolaroids = polaroids.filter((polaroid) => polaroid.hasAttribute("data-revisit"));

    function chooseDecision(isYes) {
        if (!decisionYes || !decisionNo || !verdict) return;
        decisionYes.setAttribute("aria-pressed", String(isYes));
        decisionNo.setAttribute("aria-pressed", String(!isYes));
        verdict.textContent = isYes
            ? "התיק פוענח בהצלחה! אפשר לבחור כותרת ולעבור לתיק הבא."
            : "חוזרים לרמזים ולפרטים התומכים ובודקים מחדש! צעדים 2 עד 4 סומנו בצהוב.";
        revisitPolaroids.forEach((polaroid) => {
            polaroid.classList.toggle("is-revisit", !isYes);
            polaroid.querySelector(".polaroid-flag").hidden = isYes;
        });
        if (caseStatus) caseStatus.textContent = isYes ? "סטטוס: פוענח" : "סטטוס: בחקירה";
    }

    if (decisionYes) decisionYes.addEventListener("click", () => chooseDecision(true));
    if (decisionNo) decisionNo.addEventListener("click", () => chooseDecision(false));

    // ---- Initial state: only photo 1 is developed ----
    polaroids.forEach((polaroid, index) => setState(polaroid, index === 0 ? "exposed" : "locked"));
    announce("התחילו כאן: לחצו על תמונה 1 כדי למתוח חוט אדום אל התמונה הבאה.");

    layoutStrings();
    if ("ResizeObserver" in window) {
        new ResizeObserver(layoutStrings).observe(board);
    }
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(layoutStrings);
    }
}

/**
 * Stage 4: evidence file carousel (Bootstrap carousel, no autoplay).
 * Announces the current page to screen readers through a polite live region.
 */
function initEvidenceCarousel() {
    const carousel = document.getElementById("evidence-carousel");
    const status = document.getElementById("evidence-status");
    if (!carousel || !status) return;

    carousel.addEventListener("slid.bs.carousel", (event) => {
        status.textContent = event.relatedTarget.getAttribute("aria-label") || "";
    });
}

/** Highlight the selected radio/checkbox option label (fallback for browsers without :has()). */
function initAnswerSelectionListeners() {
    const optionInputs = document.querySelectorAll('.comic-option-label input[type="radio"], .comic-option-label input[type="checkbox"]');

    optionInputs.forEach((input) => {
        input.addEventListener("change", function () {
            if (this.type === "radio") {
                document.querySelectorAll(`input[type="radio"][name="${this.name}"]`).forEach((groupInput) => {
                    groupInput.closest(".comic-option-label")?.classList.remove("is-selected");
                });
            }
            this.closest(".comic-option-label")?.classList.toggle("is-selected", this.checked);
        });
    });
}
