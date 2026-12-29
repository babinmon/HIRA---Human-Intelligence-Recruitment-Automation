import { X, AlertCircle } from 'lucide-react'
import { useInterviewStore } from '../store/interview'

export default function ErrorBanner() {
  const { error, clearError } = useInterviewStore()
  if (!error) return null

  return (
    <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-red-900/30 border border-red-700/40 text-red-300 text-sm animate-fade-in">
      <AlertCircle className="w-4 h-4 shrink-0" />
      <span className="flex-1">{error}</span>
      <button onClick={clearError} className="text-red-400 hover:text-red-200 transition-colors">
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}
