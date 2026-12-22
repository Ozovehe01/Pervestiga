// The # network: line try_code's server runs get, from the page or from the server. Pure.
import { languageConfig, type LanguageId } from "../code/languages";

/**
 * try_code on the server reaches any site: a # network: line of its own is kept, else one giving full
 * access goes at the end (directives count anywhere), so the error line numbers stay the code's own.
 */
export function withNetwork(language: LanguageId, code: string): string {
  const comment = languageConfig(language).comment ?? "#";
  return /^\s*(#|\/\/|!|%)\s*network\s*:/im.test(code) ? code : `${code}\n${comment} network: on`;
}
