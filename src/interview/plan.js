// Interview length and pacing. The browser and the Worker share this file so they
// always agree on who asks the next question and when the interview closes.

/** Minutes. 0 is the short practice with five fixed questions. */
export const lengths = [0, 30, 60, 90];
export const maxTurns = 60;

const short = ["introduction", "teamwork", "skills", "followup", "closing"];
const timed = ["introduction", "experience", "skills", "teamwork", "closing"];
/** @param {number} minutes */
export const topics = (minutes) => (minutes ? timed : short);

/** The last 2–5 minutes belong to the candidate's own question. @param {number} minutes */
export const closingSeconds = (minutes) => Math.min(300, minutes * 4);

/** The next question. Speakers: 0 HR, 1 project manager, 2 senior engineer.
 * @param {number} minutes @param {number} elapsed seconds @param {number} count answers so far */
export function interviewStep(minutes, elapsed, count) {
  if (!minutes) return { topic: short[count], speaker: [0, 1, 2, 2, 0][count], last: count === 4 };
  const total = minutes * 60;
  if (!count) return { topic: "introduction", speaker: 0, last: false };
  if (elapsed >= total - closingSeconds(minutes) || count >= maxTurns - 1)
    return { topic: "closing", speaker: 0, last: true };
  const [topic, panel] =
    elapsed < total * 0.3
      ? ["experience", [0, 1]]
      : elapsed < total * 0.7
        ? ["skills", [2, 2, 1]]
        : ["teamwork", [1, 0]];
  return { topic, speaker: panel[count % panel.length], last: false };
}
