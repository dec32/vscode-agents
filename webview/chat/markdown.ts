import MarkdownIt from 'markdown-it'
import { linkKind } from '../../src/shared/links'
import { app } from '../state.svelte'

// HTML and remote images stay disabled. Only a user click opens a destination.
const parser = new MarkdownIt({ html: false, breaks: true, linkify: true })
parser.disable('image')
parser.linkify.set({ fuzzyLink: false, fuzzyEmail: false })
parser.validateLink = (href) => !!linkKind(href)

export function renderMarkdown(text: string) {
  return parser.render(text)
}

export function followLinks(body: HTMLElement) {
  function open(event: MouseEvent) {
    const anchor = event.target instanceof Element && event.target.closest('a')
    if (!anchor) return
    event.preventDefault()
    event.stopPropagation()
    const href = anchor.getAttribute('href')
    if (href && linkKind(href)) app.send({ action: 'openLink', href })
  }
  body.addEventListener('click', open)
  return () => body.removeEventListener('click', open)
}
