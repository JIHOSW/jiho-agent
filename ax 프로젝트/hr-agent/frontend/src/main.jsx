import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './style.css'

// Microsoft Clarity(사용자 행동 분석). 빌드할 때 VITE_CLARITY_ID가 있을 때만 켠다.
const clarityId = import.meta.env.VITE_CLARITY_ID
if (clarityId) {
  window.clarity = window.clarity || ((...args) => (window.clarity.q = window.clarity.q || []).push(args))
  const script = document.createElement('script')
  script.async = true
  script.src = 'https://www.clarity.ms/tag/' + encodeURIComponent(clarityId)
  document.head.append(script)
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
