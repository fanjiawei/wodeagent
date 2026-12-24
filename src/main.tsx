import {render} from 'ink';
import MyApp from "./tui/App";

const {waitUntilExit} = render(<MyApp/>);

await waitUntilExit();

console.log('App exited');
