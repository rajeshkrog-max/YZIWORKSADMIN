import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom'
import Home from './pages/Home'
import ApplicationProcess from './pages/ApplicationProcess'
import AboutUs from './pages/AboutUs'
import MeetSera from './pages/MeetSera'
import Policies from './pages/Policies'
import NotFound from './pages/NotFound'
import AnnouncementBar from './components/AnnouncementBar'

// Marketplace (spec 0007): loaded on demand so the existing pages stay as light as before.
const Jobs = lazy(() => import('./pages/Jobs'))
const JobDetail = lazy(() => import('./pages/JobDetail'))
const SignIn = lazy(() => import('./pages/SignIn'))
const Profile = lazy(() => import('./pages/Profile'))
const MyWork = lazy(() => import('./pages/MyWork'))
const HrJobs = lazy(() => import('./pages/HrJobs'))
const HrJobEdit = lazy(() => import('./pages/HrJobEdit'))
const HrJobImport = lazy(() => import('./pages/HrJobImport'))
const HrImportRun = lazy(() => import('./pages/HrImportRun'))
const HrTeam = lazy(() => import('./pages/HrTeam'))
const HrIntake = lazy(() => import('./pages/HrIntake'))
const HrApplications = lazy(() => import('./pages/HrApplications'))

function App() {
  return (
    <BrowserRouter>
      <AnnouncementBar />
      <Suspense fallback={<div className="min-h-screen bg-surface" />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/application-process" element={<ApplicationProcess />} />
          <Route path="/about" element={<AboutUs />} />
          <Route path="/meet-sera" element={<MeetSera />} />
          <Route path="/terms" element={<Policies page="terms" />} />
          <Route path="/refund-policy" element={<Policies page="refund" />} />
          <Route path="/jobs" element={<Jobs />} />
          <Route path="/jobs/:refSlug" element={<JobDetail />} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/my-work" element={<MyWork />} />
          <Route path="/hr" element={<Navigate to="/hr/jobs" replace />} />
          <Route path="/hr/jobs" element={<HrJobs />} />
          <Route path="/hr/jobs/new" element={<HrJobEdit />} />
          <Route path="/hr/jobs/import" element={<Navigate to="/hr/import" replace />} />
          <Route path="/hr/jobs/:ref" element={<HrJobEdit />} />
          <Route path="/hr/import" element={<HrJobImport />} />
          <Route path="/hr/imports/:id" element={<HrImportRun />} />
          <Route path="/hr/team" element={<HrTeam />} />
          <Route path="/hr/intake" element={<HrIntake />} />
          <Route path="/hr/applications" element={<HrApplications />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default App
