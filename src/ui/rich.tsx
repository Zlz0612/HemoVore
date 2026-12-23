import { Fragment } from 'react'

/** 主题文案里的简单富文本：**粗体** */
export const rich = (s: string) => s.split('**').map((t, i) => (i % 2 ? <b key={i}>{t}</b> : <Fragment key={i}>{t}</Fragment>))
