// Shared cases for where a cell runs (lib/run/place.ts and the Android app's Place.kt).
type P = { kind: "auto" | "server" | "gpu" | "own"; gpu: string | null; minutes: number | null };
const p = (kind: P["kind"], gpu: string | null = null, minutes: number | null = null): P => ({ kind, gpu, minutes });
export const PLACE_CASES = {
  read: [
    { language: "python", code: "print(1)", want: p("auto") },
    { language: "python", code: "# gpu: t4\n# timeout: 90m\nx", want: p("gpu", "T4", 90) },
    { language: "python", code: "x = 1\n  #GPU: L40S", want: p("gpu", "L40S") },
    { language: "python", code: "# where: server\n# gpu: none", want: p("server") },
    { language: "python", code: "# gpu: none", want: p("auto") },
    { language: "python", code: "# timeout: 600", want: p("auto", null, 10) },
    { language: "python", code: "# timeout: soon", want: p("auto") },
    { language: "python", code: "# where: the data is\n# gpu:", want: p("auto") },
    { language: "r", code: "# where: Server\n# gpu: T4", want: p("server") },
    { language: "python", code: "# where: HuggingFace\n# gpu: A10G\n# timeout: 2h", want: p("own", "A10G", 120) },
    { language: "python", code: "# gpu: none\n# where: huggingface", want: p("own") },
    { language: "python", code: "# gpu: T4\n# where: huggingface\n# where: server", want: p("own", "T4") },
    { language: "r", code: "# where: huggingface", want: p("auto") },
    { language: "c", code: "// timeout: 2h\nint main(){}", want: p("auto", null, 120) },
  ],
  write: [
    { language: "python", code: "import torch\n", place: p("gpu", "T4", 180), want: "# gpu: T4\n# timeout: 3h\nimport torch\n" },
    { language: "python", code: "# gpu: A100\n# pip: rich\n# timeout: 3h\nx", place: p("server"), want: "# where: server\n# gpu: none\n# pip: rich\nx" },
    { language: "python", code: "# where: server\n# gpu: none\nx", place: p("auto"), want: "x" },
    { language: "python", code: "# gpu: T4\nx", place: p("own", "L40S", 180), want: "# where: huggingface\n# gpu: L40S\n# timeout: 3h\nx" },
    { language: "python", code: "x", place: p("own"), want: "# where: huggingface\n# gpu: none\nx" },
    { language: "python", code: "# where: huggingface\n# gpu: T4\nx", place: p("auto"), want: "x" },
    { language: "r", code: "x <- 1", place: p("server", null, 90), want: "# where: server\n# timeout: 90m\nx <- 1" },
    { language: "bash", code: "#!/bin/bash\nls", place: p("auto", null, 60), want: "#!/bin/bash\n# timeout: 1h\nls" },
    { language: "fortran", code: "end", place: p("auto", null, 720), want: "! timeout: 12h\nend" },
    { language: "python", code: "", place: p("gpu", null), want: "# gpu: T4\n" },
  ],
  labels: [
    { place: p("auto", null, 60), want: "" },
    { place: p("server"), want: "Server" },
    { place: p("gpu", "A10G"), want: "A10G GPU" },
    { place: p("own"), want: "Your Hugging Face" },
    { place: p("own", "T4"), want: "Your Hugging Face · T4" },
  ],
};
