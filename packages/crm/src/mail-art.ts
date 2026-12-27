const ink: Record<string, string> = {
  b: "#335cf2",
  d: "#2045c8",
  m: "#678bff",
  l: "#b1c6ff",
  p: "#ffffff",
  s: "#dce6ff",
};

const rows = [
  "...................m.",
  ".....lllllllll....mmm",
  ".....lppppppps.....m.",
  "..m..lpbbbbpps.......",
  ".mmm.lppppppps.......",
  "..m.dlpmmlmmpsd......",
  "...dmlpppppppsmd.....",
  "..dmmllpppppllmmd....",
  "..bmmsllpppllsmmb....",
  "..bmmmsllpllsmmmb....",
  "..bbmmmmbdbmmmmbb....",
  "..bbbbbbdddbbbbbb....",
  "..bbbbdddddddbbbb....",
  "..bbdddddddddddbb....",
  "..ddddddddddddddd....",
];

export const mailArt = rows.map((row) =>
  Array.from(row.matchAll(/(.)\1*/g), ([run]) => ({
    color: ink[run.charAt(0)],
    width: run.length,
  })),
);
