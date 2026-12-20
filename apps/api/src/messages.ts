import type { Request } from 'express'
import { fill } from '../../../shared/language.ts'
import type { Language, Params } from '../../../shared/language.ts'
import { spanish } from './spanish.ts'

export type MessageKey = keyof typeof spanish
export interface Message { key: MessageKey; params?: Params }

export const translate = ({ key, params }: Message, language: Language) => fill(language === 'es' ? spanish[key] : key, params)

/** La web pide el idioma elegido en Accept-Language. Sin él, inglés. */
export const languageOf = (req: Request): Language => req.acceptsLanguages('en', 'es') === 'es' ? 'es' : 'en'
