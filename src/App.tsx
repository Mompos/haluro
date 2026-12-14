import { useEffect, type ComponentType } from 'react';
import type { RouteId } from './app/routes';
import { useHashRoute } from './app/useHashRoute';
import { Header } from './components/Header';
import { Rail, TabBar } from './components/Nav';
import { SafelightDim } from './components/SafelightDim';
import { ThemeSync } from './components/ThemeSync';
import { UpdatePrompt } from './components/UpdatePrompt';
import { AjustesPage } from './features/ajustes/AjustesPage';
import { ArchivoPage } from './features/archivo/ArchivoPage';
import { MedirPage, QuimicaPage, RevelarPage, SolPage } from './features/placeholders';

const pages: Record<RouteId, ComponentType> = {
  medir: MedirPage,
  sol: SolPage,
  revelar: RevelarPage,
  quimica: QuimicaPage,
  archivo: ArchivoPage,
  ajustes: AjustesPage,
};

export default function App() {
  const route = useHashRoute();
  const Page = pages[route];

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);

  return (
    <>
      <ThemeSync />
      <Rail current={route} />
      <div className="min-h-full md:pl-rail">
        <Header route={route} />
        <main className="px-4 py-6 pb-[calc(theme(spacing.tabbar)+env(safe-area-inset-bottom)+24px)] md:px-8 md:pb-8">
          <Page />
        </main>
      </div>
      <TabBar current={route} />
      <UpdatePrompt />
      <SafelightDim />
    </>
  );
}
