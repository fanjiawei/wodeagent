import {render} from 'ink';
import MyApp from "./tui/app";

const {waitUntilExit} = render(<MyApp/>);

await waitUntilExit();

console.log('App exited');
