// Every word the reader is given about the plots, in one place. In a real artifact your build
// writes this file together with the data, so the numbers in the prose can never drift from the
// numbers in the plots.
//
// For each card:
//   title       the question the plot answers
//   result      ONE sentence that carries the answer. It is all the page itself shows.
//   status      "holds" | "tentative" | "null" | "open"
//   shows       what the plot is and what it literally shows: axes, colours, what a mark is
//   means       what YOU think it says, how sure you are, and what would change your mind
//   confidence  "low" | "medium" | "high"
//   how         how it was computed: inputs, exclusions, the statistic
//   facts       the exact numbers, as [label, value] pairs
//   rev         a stamp of the data behind the card; change it only when that data changes
//   since       when the card was added
//   answers     the Inbox item ids the card was made to answer
// Markdown works in every text. [words](#c-other-card) and [words](?state=asleep) link into the
// page; [18 of 24 units](unit:u01,u02) is a live number: it selects those units in every plot.
(function () {
  "use strict";
  var responders = "unit:u01,u02,u03,u05,u06,u07,u09,u10,u11,u13,u14,u15,u17,u18,u19,u21,u22,u23";
  var silent = "unit:u04,u08,u12,u16,u20,u24";

  window.fluxArtifact.notes({
    "@page": {
      shows: "Four plots from one recording: the mean response to the stimulus, the same response unit by unit, and two looks at what sets its size (baseline across units, and sleep within a unit).",
      means: "The stimulus drives three quarters of these units, and sleep turns the response down without turning any unit off. Whether stronger units truly respond more is not settled: the [baseline plot](#c-amp-base) cannot tell gain from expression level.",
      confidence: "medium",
    },
    "s-response": {
      means: "There is a response, the sham shows nothing, and [18 of 24 units](" + responders + ") carry it.",
    },
    "s-size": {
      means: "Within a unit, sleep scales the response by a common factor near 0.6. Across units, size goes with baseline, which needs a normalised measure before it means anything.",
    },
    "c-mean-trace": {
      title: "Does the stimulus evoke a response?",
      result: "Yes: the mean response peaks at **0.55 ΔF/F** awake, against **0.03** after a sham stimulus.",
      status: "holds",
      shows: "The mean trace across all 24 units, aligned to the stimulus (the dashed line at 0). Orange is the real stimulus; violet is the sham, which is the null on this page. Bands are ± 1 SEM across units.\n\nThe **State** switch draws the same units awake, asleep, or both.",
      means: "The stimulus drives these units and the sham does not, so what follows is an evoked response and not something locked to the trial clock.\n\nThe response is smaller asleep (0.32 against 0.55 at the peak); the [second section](#s-size) takes that up.",
      confidence: "high",
      how: "Each unit's trace is its mean over trials, with the mean of samples −10 to −1 subtracted. The mean and SEM are across units, not trials. Peak is the largest value in samples 1 to 14.",
      facts: [["Units", "24"], ["Peak, awake", "0.55 ΔF/F"], ["Peak, asleep", "0.32 ΔF/F"], ["Peak, sham", "0.03 ΔF/F"], ["Peak window", "samples 1 to 14"]],
    },
    "c-unit-heat": {
      title: "Is it every unit, or a few?",
      result: "[18 of 24 units](" + responders + ") respond; the [other six](" + silent + ") stay within the sham range.",
      status: "holds",
      shows: "One row per unit, awake; colour is the size of the response. The **Sort by** switch orders the rows by response, latency or depth. Click a row to read that unit beside the page.",
      means: "The mean in the first plot is not carried by a few strong units: three quarters of them respond.\n\nThe six that do not are spread across depths, so this does not look like a layer effect. With six units that is a weak statement.",
      confidence: "medium",
      how: "A unit responds when its awake peak is above the mean + 3 SD of the sham peaks across units (a threshold of 0.24 ΔF/F).",
      facts: [["Responding", "18"], ["Not responding", "6"], ["Threshold", "0.24 ΔF/F"], ["Latency", "2 to 7 samples"]],
    },
    "c-amp-base": {
      title: "Do units with a higher baseline respond more?",
      result: "Among the 18 responders, the peak rises with baseline (**r = 0.95**).",
      status: "tentative",
      shows: "Each dot is a unit: its baseline against its awake peak. Orange dots respond, violet ones do not; the dashed line is the response threshold. Click a dot to read that unit.",
      means: "Size scales with baseline, which is what a multiplicative gain would give. It is also what expression level alone would give: a brighter unit has a larger ΔF for the same activity.\n\nI would not read this as biology until the response is divided by baseline. If the relation survives that, it is real.",
      confidence: "low",
      how: "Pearson r over the 18 responding units. This is the only correlation tested, so nothing is corrected for multiple comparisons.",
      facts: [["r", "0.95"], ["n", "18 units"]],
    },
    "c-state-pairs": {
      title: "Is the response smaller asleep in every unit?",
      result: "All 18 responders respond less asleep, by a median factor of **0.62**.",
      status: "holds",
      since: "2026-12-14",
      shows: "Each line joins one responding unit's awake peak (orange) to its asleep peak (blue).",
      means: "Sleep scales the response down by about the same factor in every unit (0.46 to 0.72) and takes none of them below the response threshold. That is a change of gain, not a loss of responding units.",
      confidence: "medium",
      how: "The ratio of asleep peak to awake peak for each responding unit; the median and the range are across the 18 units.",
      facts: [["Median ratio", "0.62"], ["Range", "0.46 to 0.72"], ["Smaller asleep", "18 of 18"]],
    },
  }, { rev: window.DATA.rev });
})();
