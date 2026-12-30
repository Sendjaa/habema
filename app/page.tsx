export const dynamic = 'force-dynamic'

import { HeroSectionNewYear } from '@/components/home/hero-section-new-year'
import { LogoCloud } from '@/components/home/logo-cloud'
import { ActivityCategories } from '@/components/home/activity-categories'
import { PromoBanners } from '@/components/home/promo-banners'
import { VoucherSection } from '@/components/home/voucher-section'
import { FeaturedProducts } from '@/components/home/featured-products'
import { FeaturedBundles } from '@/components/home/featured-bundles'
import { ShopHeroSection } from '@/components/home/shop-hero-section'
import { ShopProducts } from '@/components/home/shop-products'
import FeaturedOpenTrips from '@/components/home/featured-opentrips'
import { CTA } from '@/components/home/cta-section'
import { FirstVisitPrompt } from '@/components/home/first-visit-prompt'

export default async function Home() {
  return (
    <>
      <HeroSectionNewYear />
      {/* <LogoCloud /> */}
      <VoucherSection />
      <ActivityCategories />
      <PromoBanners />
      <FeaturedProducts />
      <ShopHeroSection />
      <ShopProducts />
      <FeaturedBundles />
      <FeaturedOpenTrips limit={3} />
      <CTA />
      <FirstVisitPrompt />
    </>
  )
}
