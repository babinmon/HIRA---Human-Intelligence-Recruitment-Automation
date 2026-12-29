import { AnimatePresence, motion } from 'framer-motion'
import { useInterviewStore } from './store/interview'
import WelcomePage   from './pages/WelcomePage'
import OnboardPage   from './pages/OnboardPage'
import InterviewPage from './pages/InterviewPage'
import ReportPage    from './pages/ReportPage'

const pageVariants = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.3, ease: 'easeOut' } },
  exit:    { opacity: 0, y: -8, transition: { duration: 0.2 } },
}

export default function App() {
  const page = useInterviewStore((s) => s.page)

  return (
    <div className="min-h-screen flex flex-col">
      <AnimatePresence mode="wait">
        <motion.div
          key={page}
          variants={pageVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          className="flex-1 flex flex-col"
        >
          {page === 'welcome'   && <WelcomePage />}
          {page === 'onboard'   && <OnboardPage />}
          {page === 'interview' && <InterviewPage />}
          {page === 'report'    && <ReportPage />}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
