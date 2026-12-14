# Zvuky Peon Ping v českém forku

V nastavení projektu zapněte Peon Ping a vyberte zvukový balíček. Stejná volba je dostupná při přidávání, vytváření a klonování projektu. Nainstalované balíčky fungují i bez katalogu; další lze stáhnout a tlačítkem přehrávání poslechnout ukázku.

Peon Ping musí být nainstalovaný na počítači, kde agent pracuje. Tato integrace používá hooky Claude Code. Instance Claude s vlastní konfigurační složkou mají vlastní hooky a toto nastavení se na ně automaticky nepřenáší. Codex tímto nezískává zvuková oznámení.

Nastavení se kopíruje do nových worktree, včetně worktree pro pull requesty. T3 svůj projektový konfigurační soubor vyřadí z Gitu. Existující ručně vytvořený soubor přepíše až po výslovném potvrzení.

Při prvním zapnutí můžete ztišit zvuky mimo vybrané projekty. Změnu lze vrátit v Nastavení → Oznámení. Pokud je samotný Peon Ping pozastavený příkazem `peon pause`, nejprve jej obnovte příkazem `peon resume`.

# Motiv Oblivion

Oblivion je součástí nabídky motivů v tomto forku. Zvolte jej v nastavení vzhledu nebo jako motiv konkrétního projektu. Motiv, vlastní CSS, animace, hodiny a změna ikony jsou určeny pro web a desktop; mobil zachovává své nativní palety. Animace respektují omezení pohybu a hodiny se při skrytém okně zastaví.

Zdroj motivu včetně vložených fontů a ikony je v `apps/web/src/themes/oblivion.json`; není závislý na místní složce `~/.t3`. Nastavení účtů a historie konverzací nejsou součástí repozitáře.
