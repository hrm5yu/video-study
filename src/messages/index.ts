import type { Locale } from '../i18n';
import { en } from './en';
import { ja } from './ja';
import { ko } from './ko';
import { zh } from './zh';
import { zhHant } from './zhHant';

/** 日本語のカタログから導いた型。ほかの言語は `: Messages` と注釈するので、キーの不足や余りは型エラーになる。 */
export type Messages = typeof ja;

export const messages: Record<Locale, Messages> = {ja, en, zh, 'zh-Hant': zhHant, ko};
