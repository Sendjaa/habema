"use client";

import Image, { getImageProps } from "next/image";
import Link from "next/link";
import { useState } from "react";
import { motion, type Variants } from "framer-motion";
import { format } from "date-fns";
import {
  ChevronDown,
  Compass,
  Search,
  Tent,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/datetime-picker";

const DEFAULT_IMAGE = "/images/hero-new-year.webp";
const MOBILE_IMAGE = "/images/hero-new-year-mobile.webp";

interface HeroSectionNewYearProps {
  imageSrc?: string;
  imageAlt?: string;
}

export function HeroSectionNewYear({
  imageSrc = DEFAULT_IMAGE,
  imageAlt = "Kembang api Tahun Baru di atas perkemahan di pegunungan",
}: HeroSectionNewYearProps) {
  const [bookingType, setBookingType] = useState<"rental" | "opentrip">(
    "rental",
  );
  const [startDate, setStartDate] = useState<Date>();
  const [endDate, setEndDate] = useState<Date>();
  const [departDate, setDepartDate] = useState<Date>();
  const [destination, setDestination] = useState("");
  const [pax, setPax] = useState("2");

  const rentalParams = new URLSearchParams();
  if (startDate) rentalParams.set("startDate", format(startDate, "yyyy-MM-dd"));
  if (endDate) rentalParams.set("endDate", format(endDate, "yyyy-MM-dd"));
  const rentalHref = rentalParams.size
    ? `/catalog_rental?${rentalParams}`
    : "/catalog_rental";

  const opentripParams = new URLSearchParams();
  if (destination) opentripParams.set("destination", destination);
  if (departDate)
    opentripParams.set("departDate", format(departDate, "yyyy-MM-dd"));
  if (pax) opentripParams.set("pax", pax);
  const opentripHref = opentripParams.size
    ? `/opentrip?${opentripParams}`
    : "/opentrip";

  const fadeUp: Variants = {
    hidden: { opacity: 0, y: 24 },
    visible: (delay: number = 0) => ({
      opacity: 1,
      y: 0,
      transition: { duration: 0.7, delay, ease: [0.25, 1, 0.5, 1] },
    }),
  };

  const inputShell =
    "flex items-center gap-2.5 bg-white border border-border rounded-xl px-3.5 h-12 transition-all focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/30";
  const pickerShell =
    "h-12 w-full justify-start gap-2.5 rounded-xl border-border bg-white px-3.5 text-sm font-semibold hover:bg-white focus-visible:border-amber-500 focus-visible:ring-2 focus-visible:ring-amber-500/30 [&_svg]:text-black/60";
  const fieldLabel =
    "text-[11px] font-bold uppercase tracking-wider text-white/70 mb-1.5 pl-0.5";
  const backgroundImage = {
    alt: imageAlt,
    fill: true,
    sizes: "100vw",
    className: "object-cover",
    loading: "eager" as const,
    fetchPriority: "high" as const,
  };
  const { props: { srcSet: mobileSrcSet } } = getImageProps({
    ...backgroundImage,
    src: MOBILE_IMAGE,
  });

  return (
    <section className="relative min-h-svh w-full overflow-hidden bg-slate-950 items-center align-middle">
      <picture>
        {imageSrc === DEFAULT_IMAGE && (
          <source media="(width < 640px)" srcSet={mobileSrcSet} sizes="100vw" />
        )}
        <Image {...backgroundImage} src={imageSrc} />
      </picture>
      <div className="absolute inset-0 bg-linear-to-b from-slate-950/45 via-slate-950/35 to-slate-950/80" />

      <div className="relative z-10 mx-auto flex min-h-svh max-w-4xl flex-col items-center justify-center px-6 pb-16 pt-10 text-center">
        <motion.h2
          custom={0.08}
          variants={fadeUp}
          initial="hidden"
          animate="visible"
          className="text-4xl font-sans font-bold leading-[1.05] tracking-tight text-white sm:text-5xl mb-10 md:mb-20 lg:text-6xl"
        >
          Sambut 2027,{" "}
          <span className="text-amber-200">Mulai Petualangan Baru</span>
        </motion.h2>

        <motion.div
          custom={0.24}
          variants={fadeUp}
          initial="hidden"
          animate="visible"
          className="mt-8 grid w-full max-w-60 grid-cols-2 gap-1 rounded-2xl border border-amber-200/20 bg-slate-950/45 p-1 backdrop-blur-md"
        >
          {(
            [
              { key: "rental", label: "Sewa Alat", Icon: Tent },
              { key: "opentrip", label: "Open Trip", Icon: Compass },
            ] as const
          ).map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setBookingType(key)}
              aria-pressed={bookingType === key}
              className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all duration-300 ${
                bookingType === key
                  ? "bg-amber-200 text-slate-950 shadow-sm"
                  : "text-amber-50/85 hover:text-white"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </motion.div>

        <motion.div
          custom={0.32}
          variants={fadeUp}
          initial="hidden"
          animate="visible"
          className="mt-4 w-full max-w-3xl rounded-3xl border border-amber-200/20 bg-slate-950/45 p-4 text-left backdrop-blur-md sm:p-5"
        >
          {bookingType === "rental" ? (
            <div
              key="rental-fields"
              className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
            >
              <label className="flex flex-col">
                <span className={fieldLabel}>Mulai Sewa</span>
                <DateTimePicker
                  id="hero-start-date"
                  value={startDate}
                  onChange={setStartDate}
                  placeholder="Pilih tanggal"
                  className={pickerShell}
                />
              </label>

              <label className="flex flex-col">
                <span className={fieldLabel}>Selesai Sewa</span>
                <DateTimePicker
                  id="hero-end-date"
                  value={endDate}
                  onChange={setEndDate}
                  placeholder="Pilih tanggal"
                  fromDate={startDate}
                  className={pickerShell}
                />
              </label>

              <Button
                asChild
                variant="secondary"
                className="h-12 rounded-xl bg-amber-200 px-7 text-xs font-bold uppercase text-slate-950 shadow-lg hover:bg-amber-100 shadow-black/25 active:scale-[0.98]"
              >
                <Link href={rentalHref}>
                  <Search className="h-4 w-4" />
                  Cari Alat
                </Link>
              </Button>
            </div>
          ) : (
            <div
              key="opentrip-fields"
              className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1.2fr_1fr_1fr_auto]"
            >
              <label className="flex flex-col">
                <span className={fieldLabel}>Destinasi</span>
                <div className={inputShell}>
                  <Compass className="h-4 w-4 shrink-0 text-amber-800" />
                  <select
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    className="w-full cursor-pointer appearance-none bg-transparent pr-5 text-sm font-semibold text-stone-800 focus:outline-none"
                  >
                    <option value="">Pilih gunung</option>
                    <option value="gede-pangrango">Gede Pangrango</option>
                    <option value="merbabu">Gunung Merbabu</option>
                    <option value="prau">Gunung Prau</option>
                    <option value="rinjani">Gunung Rinjani</option>
                  </select>
                  <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
                </div>
              </label>

              <label className="flex flex-col">
                <span className={fieldLabel}>Keberangkatan</span>
                <DateTimePicker
                  id="hero-depart-date"
                  value={departDate}
                  onChange={setDepartDate}
                  placeholder="Pilih tanggal"
                  className={pickerShell}
                />
              </label>

              <label className="flex flex-col">
                <span className={fieldLabel}>Peserta</span>
                <div className={inputShell}>
                  <Users className="h-4 w-4 shrink-0 text-amber-800" />
                  <select
                    value={pax}
                    onChange={(e) => setPax(e.target.value)}
                    className="w-full cursor-pointer appearance-none bg-transparent pr-5 text-sm font-semibold text-stone-800 focus:outline-none"
                  >
                    <option value="1">1 Orang</option>
                    <option value="2">2 Orang</option>
                    <option value="3">3 Orang</option>
                    <option value="4">4+ Orang</option>
                  </select>
                  <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
                </div>
              </label>

              <Button
                asChild
                variant="secondary"
                className="h-12 rounded-xl bg-amber-200 px-7 text-xs font-bold uppercase text-slate-950 shadow-lg hover:bg-amber-100 shadow-black/25 active:scale-[0.98]"
              >
                <Link href={opentripHref}>
                  <Search className="h-4 w-4" />
                  Cari Trip
                </Link>
              </Button>
            </div>
          )}
        </motion.div>

        <motion.div
          custom={0.4}
          variants={fadeUp}
          initial="hidden"
          animate="visible"
          className="mt-8 flex flex-col items-center gap-3 sm:flex-row"
        >
          <div className="flex -space-x-2.5">
            {[
              "https://i.pinimg.com/1200x/ed/65/02/ed65027a80e9751a36aa504460ba7694.jpg",
              "https://i.pinimg.com/1200x/3d/f6/cb/3df6cb7c9feaf11791ab725fdea0d372.jpg",
              "https://i.pinimg.com/736x/ca/3e/c5/ca3ec5e1cb2553c0c89db029ff67d7cf.jpg",
            ].map((src) => (
              <div
                key={src}
                className="relative h-8 w-8 overflow-hidden rounded-full bg-stone-300 ring-2 ring-amber-100/70"
              >
                <Image
                  src={src}
                  alt=""
                  fill
                  sizes="32px"
                  className="object-cover"
                />
              </div>
            ))}
          </div>
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-white/80 sm:text-[11px]">
            Bergabung dengan 2.000+ petualang
          </div>
        </motion.div>
      </div>
    </section>
  );
}
