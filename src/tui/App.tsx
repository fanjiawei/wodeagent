import {Box, Text} from 'ink';
import {useState} from 'react';
import TextInput from 'ink-text-input';
import mainAgent from '../main-agent/mainAgent';

const MyApp = () => {
    const [input, setInput] = useState('');
    const [resp, setResp] = useState('');
    const onSubmit = async (value) => {
        const r = await mainAgent.invoke({
            messages: [{role: "user", content: value}],
        });
        setResp(JSON.stringify(r, null, 2));
    }
    return <Box flexDirection="column" height='100%' width='100%'>
        <Box>
            <Text>{resp}</Text>
        </Box>
        <Box width='100%' borderStyle="single">
            <TextInput value={input} onChange={setInput} showCursor={true} placeholder='请输入'
                       onSubmit={onSubmit}/>
        </Box>
    </Box>
}

export default MyApp;
