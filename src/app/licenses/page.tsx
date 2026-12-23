import type { Metadata } from 'next'
import { ArticleHeader } from '../../components/ArticleHeader'
import { modelHub, modelSource } from '../../project-links'

export const metadata: Metadata = {
  title: 'Open-source credits',
  alternates: { canonical: '/licenses' },
  description: 'Open-source software, data, and artwork used by BetterTile.',
}

export default function LicensesPage() {
  return (
    <main className="page licenses-page">
      <ArticleHeader />
      <h1 className="page-title">Open-source credits</h1>
      <ul className="licenses-list">
        <li><strong>Stockfish 19</strong> runs via Nathan Rugg’s Stockfish.js 19.0.1 WebAssembly port. <a href="/runtime/stockfish-license.txt">GPLv3 license</a> · <a href="https://github.com/nmrugg/stockfish.js/tree/v19.0.1">Corresponding source and build instructions</a></li>
        <li><strong>Fenshot</strong> (Copyright (c) 2026 SORTINO LABS S.R.L.) is no longer used by the app. Its MIT-licensed test fixtures and baseline are used in benchmarks. <a href="/runtime/third-party-notices.txt">MIT notices</a> · <a href="https://github.com/scoriiu/fenshot">Source</a></li>
        <li><strong>Board photos</strong> for training, testing and the demo come from the <a href="https://github.com/samryan18/chess-dataset">Chess Board Dataset</a> by Samuel Ryan, Mukund Venkateswaran, Kurt Convey and Michael Deng. <a href="/runtime/third-party-notices.txt">MIT notices</a></li>
        <li><strong>BetterTile</strong> reads each square. <a href="/runtime/chess-tile-cnn-license.txt">Reader source license (MIT)</a> · <a href={`${modelHub}/blob/main/WEIGHTS.md`}>Model weights and training data</a> · <a href={modelSource}>Source and training code</a></li>
        <li><strong>ONNX Runtime Web</strong> by Microsoft. <a href="https://github.com/microsoft/onnxruntime/blob/main/LICENSE">MIT license</a></li>
        <li><strong>chess.js</strong> by Jeff Hlywa. <a href="https://github.com/jhlywa/chess.js/blob/master/LICENSE">BSD-2-Clause license</a></li>
        <li><strong>PGN Parser</strong> by Michael Liebelt. <a href="/runtime/pgn-parser-license.txt">Apache 2.0 license</a> · <a href="https://github.com/mliebelt/pgn-parser">Source</a></li>
        <li><strong>Opening statistics</strong> are aggregated from 25,000 finished games in the October 2025 <a href="https://database.lichess.org/#standard_games">Lichess standard rated database</a>, released under CC0.</li>
        <li><strong>Opening names</strong> from the <a href="https://github.com/lichess-org/chess-openings">Lichess chess-openings dataset</a>, released under CC0.</li>
        <li><strong>Boards, piece sets, move classification icons, and move sounds</strong> are from <a href="https://www.chess.com/">Chess.com</a>. Boards and pieces were collected by <a href="https://github.com/GiorgioMegrelli/chess.com-boards-and-pieces">GiorgioMegrelli/chess.com-boards-and-pieces</a>. Chess.com owns them; this project isn’t affiliated with or endorsed by Chess.com.</li>
        <li><strong>Import marks</strong> from <a href="https://simpleicons.org/">Simple Icons</a>. The Chess.com and Lichess marks identify the respective import sources.</li>
        <li><strong>Instrument Sans</strong> by Instrument. <a href="/runtime/instrument-sans-license.txt">SIL Open Font License</a></li>
      </ul>
    </main>
  )
}
