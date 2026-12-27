'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const banco = require('../scripts/lib/banco-de-fora.js');

const FORA = 'postgres://app:segredo@db.exemplo.com:5432/loja';

function comPasta(arquivos, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banco-de-fora-'));
  try {
    Object.keys(arquivos).forEach(function (f) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), arquivos[f]);
    });
    return fn(dir);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// a pasta padrao nao existe: nenhum .env da maquina entra no teste
const VAZIA = path.join(os.tmpdir(), 'banco-de-fora-nao-existe');
const achados = (comando, dir, opc) => {
  const r = banco.conferir(comando, !!(opc && opc.ps), dir || VAZIA, (opc && opc.env) || {});
  return r && r.achados.map((a) => a.nome + '|' + a.onde + '|' + a.host);
};

test('banco-de-fora: o endereco no comando, nas formas do bash e do PowerShell', () => {
  const um = ['DATABASE_URL|no comando|db.exemplo.com'];
  for (const c of ['DATABASE_URL=' + FORA + ' npm test', 'export DATABASE_URL="' + FORA + '" && npx jest',
    'cross-env DATABASE_URL=' + FORA + ' npm run test:unit', 'env DATABASE_URL=' + FORA + ' python -m pytest -q',
    'bash -c "DATABASE_URL=' + FORA + ' go test ./..."']) assert.deepStrictEqual(achados(c), um, c);
  assert.deepStrictEqual(achados('$env:DATABASE_URL = "' + FORA + '"; npm test', null, { ps: true }), um);
  // o valor escrito na frente de um comando so vale para ele
  assert.deepStrictEqual(achados('DATABASE_URL=' + FORA + ' node migrar.js; npm test'), []);
});

test('banco-de-fora: o que nao roda teste nao e olhado', () => {
  for (const c of ['DATABASE_URL=' + FORA + ' npm start', 'npm install jest', 'git commit -m "npm test"', 'cat test/a.test.js',
    'grep pytest requirements.txt', 'npm run latest', 'echo DATABASE_URL=' + FORA]) assert.strictEqual(achados(c), null, c);
});

test('banco-de-fora: o .env diz a linha, e o comando vale mais que o ambiente, que vale mais que o arquivo', () => {
  comPasta({ '.env': '# x\nDB_NAME=a\nDATABASE_URL="' + FORA + '" # prod\n', 'api/.env': 'H=db.api.com\nDB_HOST=${H}\n',
    '.env.ci': 'REDIS_URL=redis://cache.exemplo.com\n' }, (dir) => {
    assert.deepStrictEqual(achados('npm test', dir), ['DATABASE_URL|.env:3|db.exemplo.com']);
    assert.deepStrictEqual(achados('cd api && npm test', dir), ['DB_HOST|.env:2|db.api.com']);
    assert.deepStrictEqual(achados('node --env-file=.env.ci --test', dir), ['REDIS_URL|.env.ci:1|cache.exemplo.com']);
    const env = { DATABASE_URL: 'mysql://u:p@amb.exemplo.com/x' };
    assert.deepStrictEqual(achados('npm test', dir, { env }), ['DATABASE_URL|no ambiente|amb.exemplo.com']);
    assert.deepStrictEqual(achados('DATABASE_URL=postgres://localhost/x npm test', dir, { env }), []);
  });
  comPasta({ '.env': 'DATABASE_URL=' + FORA + '\n', '.env.test': 'DATABASE_URL=postgres://localhost/t\n' }, (dir) => {
    assert.deepStrictEqual(achados('npm test', dir), [], 'o .env.test vale mais que o .env');
  });
  comPasta({ '.env': 'DATABASE_URL=' + FORA + '\nTEST_DATABASE_URL=postgres://localhost/t\n' }, (dir) => {
    assert.deepStrictEqual(achados('npm test', dir), [], 'o projeto ja separou o banco do teste');
  });
});

test('banco-de-fora: banco desta maquina cala', () => {
  for (const v of ['postgres://u:p@localhost:5432/a', 'postgres://127.0.0.1/a', 'redis://[::1]:6379', 'postgres://db:5432/a',
    'sqlite:///tmp/a.db', 'file:./dev.db', './dev.db', 'postgres:///a', '', 'mongodb://host.docker.internal/a']) {
    assert.strictEqual(banco.hostDe('DATABASE_URL', v), '', v);
  }
  assert.strictEqual(banco.hostDe('PGHOST', '/var/run/postgresql'), '');
});

test('banco-de-fora: a senha nunca sai, nem quando o endereco vem torto', () => {
  for (const v of ['postgres://u:se@gredo@db.exemplo.com/a', 'postgres://u:se/gredo@db.exemplo.com/a',
    'postgres://u:se#gredo@db.exemplo.com/a', 'u:segredo@db.exemplo.com']) {
    const r = banco.aviso(banco.conferir("DATABASE_URL='" + v + "' npm test", false, VAZIA, {}));
    assert.ok(r && r.includes('DATABASE_URL (no comando): nao consegui ler o host'), v + '\n' + r);
    assert.ok(!/gredo/.test(r), 'vazou: ' + r);
  }
  const bom = banco.aviso(banco.conferir('DATABASE_URL="' + FORA + '?password=segredo" npm test', false, VAZIA, {}));
  assert.ok(bom.includes('host db.exemplo.com') && !/segredo|loja|app:/.test(bom), bom);
});

test('banco-de-fora: o .env que existe e nao se le e dito; o que nao existe cala', () => {
  comPasta({ '.env/x': '' }, (dir) => {
    assert.strictEqual(banco.aviso(banco.conferir('npm test', false, dir, {})), null, 'a pasta .env nao e arquivo');
  });
  comPasta({ '.env': '#'.repeat(300 * 1024) }, (dir) => {
    assert.match(String(banco.aviso(banco.conferir('npm test', false, dir, {}))), /\.env: nao consegui ler o arquivo/);
  });
  assert.strictEqual(banco.aviso(banco.conferir('npm test', false, VAZIA, {})), null);
});

test('banco-de-fora: comando e valor enormes saem rapido', () => {
  const t = Date.now();
  achados('npm ' + '-x '.repeat(20000) + 'y');
  banco.hostDe('DATABASE_URL', 'a'.repeat(200000));
  banco.hostDe('DATABASE_URL', 'x://' + 'a.'.repeat(100000) + '@');
  comPasta({ '.env': 'DB_URL=' + ' '.repeat(200000) + 'x\n' }, (dir) => achados('npm test', dir));
  assert.ok(Date.now() - t < 5000, (Date.now() - t) + ' ms');
});

test('banco-de-fora: todo host da URL conta: os depois da virgula e o ?host= do Postgres', () => {
  for (const v of ['postgres://localhost:5432,db.prod.com:5432/app', 'postgres:///app?host=db.prod.com',
    'postgres://localhost/app?sslmode=require&host=localhost,db.prod.com:5432']) {
    assert.strictEqual(banco.hostDe('DATABASE_URL', v), 'db.prod.com', v);
  }
  assert.strictEqual(banco.hostDe('DATABASE_URL', 'postgres:///app?host=/var/run/postgresql'), '');
  assert.strictEqual(banco.hostDe('DATABASE_URL', 'postgres:///app?host=%2Ftmp'), '');
  assert.strictEqual(banco.hostDe('DATABASE_URL', 'postgres:///app?host=se@gredo'), null);
});

test('banco-de-fora: DSN do PDO, Data Source de arquivo e nome interno de nuvem', () => {
  assert.strictEqual(banco.hostDe('DATABASE_DSN', 'mysql:host=localhost;dbname=app'), '');
  assert.strictEqual(banco.hostDe('DATABASE_DSN', 'pgsql:host=db.prod.com;dbname=app'), 'db.prod.com');
  assert.strictEqual(banco.hostDe('DATABASE_URL', 'Data Source=app.db'), '');
  assert.strictEqual(banco.hostDe('DATABASE_URL', 'Data Source=app.sqlite3;Cache=Shared'), '');
  for (const h of ['db.prod.internal', 'servidor.local']) {
    assert.strictEqual(banco.hostDe('DATABASE_URL', 'postgres://u:p@' + h + '/app'), h);
  }
  assert.strictEqual(banco.hostDe('DATABASE_URL', 'postgres://gateway.docker.internal/a'), '');
});

test('banco-de-fora: a variavel de TEST cobre so a de mesmo nome', () => {
  comPasta({ '.env': 'TEST_REDIS_URL=redis://localhost\nDATABASE_URL=' + FORA + '\n' }, (dir) => {
    assert.deepStrictEqual(achados('npm test', dir), ['DATABASE_URL|.env:2|db.exemplo.com']);
  });
  comPasta({ '.env': 'LATEST_DB_URL=' + FORA + '\n' }, (dir) => {
    assert.deepStrictEqual(achados('npm test', dir), ['LATEST_DB_URL|.env:1|db.exemplo.com']);
  });
});

test('banco-de-fora: todo teste da linha e olhado, com as variaveis e a pasta dele', () => {
  assert.deepStrictEqual(achados('npx jest unit && DATABASE_URL=' + FORA + ' npm test'),
    ['DATABASE_URL|no comando|db.exemplo.com']);
  comPasta({ 'api/.env': 'DB_URL=' + FORA + '\n' }, (dir) => {
    assert.deepStrictEqual(achados('npm test && cd api && npm test', dir), ['DB_URL|.env:1|db.exemplo.com']);
  });
});

test('banco-de-fora: o ~ do .env citado, a ordem do --env-file e a variavel do Spring', () => {
  comPasta({ 'app/.env.prod': 'DB_URL=' + FORA + '\n' }, (dir) => {
    assert.deepStrictEqual(achados('dotenv -e ~/app/.env.prod -- jest', null, { env: { HOME: dir } }),
      ['DB_URL|~/app/.env.prod:1|db.exemplo.com']);
  });
  comPasta({ '.env': 'DB_URL=postgres://localhost/a\n', '.env.prod': 'DB_URL=' + FORA + '\n' }, (dir) => {
    assert.deepStrictEqual(achados('node --env-file=.env --env-file=.env.prod --test', dir),
      ['DB_URL|.env.prod:1|db.exemplo.com']);
    assert.deepStrictEqual(achados('dotenv -e .env -e .env.prod -- jest', dir), [], 'no dotenv o primeiro vence');
  });
  assert.deepStrictEqual(achados('SPRING_DATASOURCE_URL=jdbc:postgresql://db.prod.com/app ./mvnw test'),
    ['SPRING_DATASOURCE_URL|no comando|db.prod.com']);
});

test('banco-de-fora: o aviso fraco nao gasta o forte, e o corte diz quantos ficaram de fora', () => {
  const id = 'banco-fraco-' + process.pid + '-' + Date.now();
  const antes = process.env.SWORN_TMP;
  comPasta({ 'x': '' }, (dir) => {
    process.env.SWORN_TMP = dir;
    const rodar = (c) => banco.doGancho({ session_id: id, cwd: VAZIA, tool_name: 'Bash', tool_input: { command: c } });
    try {
      assert.match(rodar("DB_URL='u:p@example.com' npm test").systemMessage, /nao consegui ler o host/);
      assert.strictEqual(rodar("DB_URL='u:p@example.com' npm test"), null, 'o fraco sai uma vez');
      assert.match(rodar('DB_URL=' + FORA + ' npm test').systemMessage, /host db\.exemplo\.com/);
      assert.strictEqual(rodar('DB_URL=' + FORA + ' npm test'), null);
    } finally { if (antes === undefined) delete process.env.SWORN_TMP; else process.env.SWORN_TMP = antes; }
  });
  const seis = ['A', 'B', 'C', 'D', 'E', 'F'].map((l) => l + '_DB_URL=' + FORA).join(' ');
  assert.match(banco.aviso(banco.conferir(seis + ' npm test', false, VAZIA, {})), /\n {2}- e mais 1\n/);
});

test('banco-de-fora: H2, driver com dois nomes, SQL Server com instancia e lista de hosts', () => {
  const de = (v, nome) => banco.hostDe(nome || 'DATABASE_URL', v);
  for (const v of ['jdbc:h2:mem:test;DB_CLOSE_DELAY=-1', 'jdbc:h2:~/app.dados', 'jdbc:h2:file:./a.b', 'jdbc:hsqldb:mem:x', 'Server=(localdb)\\MSSQLLocalDB;Database=a',
    'Server=(local);Database=a', 'Data Source=.\\SQLEXPRESS;Database=a', 'Data Source=:memory:', 'Data Source=./dados/app.dados', 'Data Source=C:\\dados.v1\\app.dados',
    'host=/var/run/a.b dbname=x', 'Server=localhost,1433;Database=a', 'jdbc:sqlserver://localhost\\X:1433;databaseName=a;password=p@s.s']) assert.strictEqual(de(v), '', v);
  for (const v of ['jdbc:h2:tcp://db.prod.com/~/a', 'jdbc:hsqldb:hsql://db.prod.com/a', 'jdbc:mysql:loadbalance://localhost:3306,db.prod.com:3306/a', 'jdbc:sqlserver://db.prod.com:1433;databaseName=a;password=p@s.s',
    'jdbc:sqlserver://db.prod.com\\X;databaseName=a', 'jdbc:sqlserver://;serverName=db.prod.com;databaseName=a', 'Server=tcp:db.prod.com,1433;Database=a', 'Server=db.prod.com\\X;Database=a',
    'host=localhost,db.prod.com port=5432', 'Data Source=db.prod.com:1521/orcl', 'Data Source=//db.prod.com/orcl']) assert.strictEqual(de(v), 'db.prod.com', v);
  assert.strictEqual(de('host=loja.db port=5432'), 'loja.db', 'a extensao de arquivo so vale no Data Source');
  assert.strictEqual(de('localhost:5432,db.prod.com:5432', 'PGHOST'), 'db.prod.com');
  assert.strictEqual(de('host=$SENHA x'), null);
});

test('banco-de-fora: IPv6 sem colchetes, DataSource e file: do SQLite, server= do JDBC, @ com ; na senha e Derby', () => {
  const de = (v, nome) => banco.hostDe(nome || 'DATABASE_URL', v);
  for (const [v, nome] of [['::1', 'PGHOST'], ['host=::1 dbname=app'], ['DataSource=:memory:'], ['DataSource=app.db'],
    ['Data Source=file:memdb1?mode=memory&cache=shared'], ['jdbc:derby:memory:testdb;create=true'],
    ['jdbc:sqlserver://;server=localhost;databaseName=a']]) assert.strictEqual(de(v, nome), '', v);
  assert.strictEqual(de('2001:db8::5', 'PGHOST'), '[2001:db8::5]');
  for (const v of ['jdbc:sqlserver://;server=db.prod.com;databaseName=app', 'sqlserver://sa:12;x' + '@db.prod.com?database=app',
    'sqlserver://sa:Pa;ss' + '@db.prod.com?database=app', 'DataSource=db.prod.com;Database=a', 'jdbc:derby://db.prod.com:1527/a',
    'sqlserver://db.prod.com:1433;database=a;user=sa;password=p@ss;']) assert.strictEqual(de(v), 'db.prod.com', v);
});
