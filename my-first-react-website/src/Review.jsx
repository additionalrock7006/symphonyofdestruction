import { ThemeProvider, createTheme } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import StarRating from './StarRating.jsx'

const theme = createTheme({
  palette: {
    primary: {
      main: '#815100',
    },
    secondary: {
      main: '#f59e0b', 
    },
    background: {
      default: '#f8fafc',
      paper: '#ffffff',
    },
  },
  typography: {
    fontFamily: '"Poppins", "Roboto", "Helvetica", "Arial", sans-serif',
    h1: {
      fontSize: '1.5rem',
      fontWeight: 700,
    },
    body2: {
      fontSize: '0.95rem',
    },
  },
});

export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <StarRating/>
    </ThemeProvider>
  );
}
