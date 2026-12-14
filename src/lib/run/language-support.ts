// Files written next to a server run's code for R, MATLAB (GNU Octave) and Julia cells, so their
// figures come back like Python's: pv_capture.py --collect gathers the images a run wrote, and
// these make each language write them without the user saving anything. The R and Octave files
// were run for real (Ubuntu 24.04's R 4.3 and Octave 8.4, 2026-11-18); the Julia one was not.

/** R: plots go to figure-N.png instead of Rplots.pdf (Rscript reads .Rprofile from the working directory). */
export const R_PROFILE = `options(device = function(...) grDevices::png(filename = "figure-%d.png", width = 1200, height = 900, res = 150))
`;

/**
 * Octave: runs main.m headless (gnuplot toolkit, figures hidden), prints an error with its line in
 * main.m, then saves every open figure as figure-N.png. Only the toolkit's own warning is silenced.
 */
export const OCTAVE_RUNNER = `% Pervestiga: runs main.m on GNU Octave, then saves every open figure as figure-N.png.
pv_w = warning();
warning("off", "all");
graphics_toolkit("gnuplot");
warning(pv_w);
set(0, "defaultfigurevisible", "off");
pv_status = 0;
try
  run("main.m");
catch pv_err
  fprintf(stderr, "error: %s\\n", pv_err.message);
  for pv_i = 1:numel(pv_err.stack)
    if strcmp(pv_err.stack(pv_i).name, "main") && pv_err.stack(pv_i).line > 0
      fprintf(stderr, "error: called from main.m:%d\\n", pv_err.stack(pv_i).line);
    end
  end
  pv_status = 1;
end
pv_figs = sort(findall(0, "type", "figure"));
for pv_i = 1:numel(pv_figs)
  try
    print(pv_figs(pv_i), sprintf("figure-%d.png", pv_i), "-dpng", "-r150");
  catch
  end
end
exit(pv_status);
`;

/** Julia: runs main.jl; if it used Plots.jl and saved no image itself, saves the current plot. */
export const JULIA_RUNNER = `# Pervestiga: runs main.jl, then saves the current Plots.jl plot if the code saved no image itself.
try
    include("main.jl")
finally
    try
        if isdefined(Main, :Plots) && !any(f -> endswith(f, ".png") || endswith(f, ".svg"), readdir())
            Base.invokelatest(Main.Plots.savefig, Base.invokelatest(Main.Plots.current), "figure-1.png")
        end
    catch
    end
end
`;
