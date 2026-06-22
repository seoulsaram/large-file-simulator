import './App.css';
import Board from './components/Board';
import Sidebar from './components/Sidebar';
import StatusBoard from './components/StatusBoard';

function App() {
  return (
    <main className='app'>
      <h1>대용량 파일 목록 UI</h1>
      <section className='section status-board'>
        <StatusBoard />
      </section>
      <section className='section main-content'>
        <Sidebar />
        <Board />
      </section>
    </main>
  );
}

export default App;
