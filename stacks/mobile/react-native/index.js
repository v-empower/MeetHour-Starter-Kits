// App entry: registers the kit app (src/App.tsx) under the name the native projects start (app.json "name").
import { AppRegistry } from 'react-native';
import App from './src/App';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
