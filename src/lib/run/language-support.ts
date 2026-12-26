// Files written next to a server run's code for R, MATLAB (GNU Octave) and Julia cells, so their
// figures come back like Python's: pv_capture.py --collect gathers the images a run wrote, and
// these make each language write them without the user saving anything. The R and Octave files
// were run for real (Ubuntu 24.04's R 4.3 and Octave 8.4, 2026-11-18); the Julia one on the server (2026-12-26).

/** R: plots go to figure-N.png instead of Rplots.pdf (Rscript reads .Rprofile from the working directory). */
export const R_PROFILE = `options(device = function(...) grDevices::png(filename = "figure-%d.png", width = 1200, height = 900, res = 150))
`;

/**
 * Octave: runs main.m headless (gnuplot toolkit, figures hidden), prints an error with its line in
 * main.m, then saves every open figure as figure-N.png. Silenced: the toolkit's own warnings, and
 * those of Octave's packages about each other's functions.
 */
export const OCTAVE_RUNNER = `% Pervestiga: runs main.m on GNU Octave, then saves every open figure as figure-N.png.
pv_w = warning();
warning("off", "all");
graphics_toolkit("gnuplot");
pv_f = fopen(".pv_gnuplot", "w"); fputs(pv_f, "#!/bin/sh\\nexec gnuplot \\"$@\\" 2>/dev/null\\n"); fclose(pv_f); system("chmod +x .pv_gnuplot");
gnuplot_binary([pwd() "/.pv_gnuplot"]);
warning(pv_w);
warning("off", "Octave:shadowed-function");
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

/** Julia: runs main.jl; every plot it displays is saved as figure-N.png, in order; if none was, the current Plots.jl plot. */
export const JULIA_RUNNER = `# Pervestiga: runs main.jl and keeps what it displays that can be a picture (Plots, Makie, Gadfly) as figure-N.png.
module PvFigures
struct Keep <: AbstractDisplay end
const kept = Ref(0)
function Base.display(::Keep, x)
    Base.invokelatest(showable, MIME("image/png"), x) || throw(MethodError(display, (Keep(), x)))
    write("figure-$(kept[] += 1).png", Base.invokelatest(repr, MIME("image/png"), x))
    nothing
end
on_top() = (filter!(d -> !(d isa Keep), Base.Multimedia.displays); pushdisplay(Keep()))
on_top()
# A plotting package puts its own display on top when it loads: this one goes back above it.
push!(Base.package_callbacks, _ -> on_top())
end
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
