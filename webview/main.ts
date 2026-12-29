import { setLanguage } from '../src/shared/i18n'
import { mount } from 'svelte'
import App from './App.svelte'
import { app } from './state.svelte'
import './styles/theme.css'
import './styles/chat.css'
import './styles/composer.css'
import './styles/sidebar.css'
import './styles/projects.css'

setLanguage(document.documentElement.lang)
mount(App, { target: document.body })
app.connect()
