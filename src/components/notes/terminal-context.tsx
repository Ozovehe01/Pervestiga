"use client";
// A cell's way to the note's Terminal: a command typed in one is run there instead (note-view.tsx opens it).
import { createContext, useContext } from "react";

const Ctx = createContext<((command: string) => void) | null>(null);
export const RunInTerminal = Ctx.Provider;
export const useRunInTerminal = () => useContext(Ctx);
