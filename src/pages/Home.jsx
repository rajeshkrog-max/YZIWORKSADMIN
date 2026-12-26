import Navbar from '../components/Navbar'
import HeroSlider from '../components/HeroSlider'
import SeraPromo from '../components/SeraPromo'
import Hero from '../components/Hero'
import Programs from '../components/Programs'
import PoweredBy from '../components/PoweredBy'
import AIAdvantage from '../components/AIAdvantage'
import FinalCTA from '../components/FinalCTA'
import Footer from '../components/Footer'
import { usePageSeo } from '../hooks/usePageSeo'
import { PUBLIC_ROUTES_SEO } from '../config/seo'

function Home() {
  usePageSeo(PUBLIC_ROUTES_SEO['/'])
  return (
    <div className="min-h-screen bg-yzi-black text-fg">
      <Navbar />
      <HeroSlider />
      <SeraPromo />
      <Hero />
      <Programs />
      <PoweredBy />
      <AIAdvantage />
      <FinalCTA />
      <Footer />
    </div>
  )
}

export default Home
