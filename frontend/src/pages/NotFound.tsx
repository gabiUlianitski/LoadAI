import { useNavigate } from "react-router-dom";
import { Box, Typography, Button } from "@mui/material";
import { Home, ArrowBack } from "@mui/icons-material";

const NotFound = () => {
  const navigate = useNavigate();

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #1a1a2e 0%, #252545 100%)',
        color: '#fff',
        textAlign: 'center',
        p: 3,
      }}
    >
      <Typography variant="h1" sx={{ fontSize: '8rem', fontWeight: 'bold', color: '#8b5cf6' }}>
        404
      </Typography>
      <Typography variant="h4" sx={{ mb: 2, color: '#e0e0f0' }}>
        Page not found
      </Typography>
      <Typography variant="body1" sx={{ mb: 4, color: '#8080a0' }}>
        Sorry, the page you are looking for does not exist.
      </Typography>
      <Box sx={{ display: 'flex', gap: 2 }}>
        <Button
          variant="contained"
          startIcon={<Home />}
          onClick={() => navigate('/')}
          sx={{
            background: 'linear-gradient(90deg, #6366f1 0%, #8b5cf6 100%)',
            '&:hover': {
              background: 'linear-gradient(90deg, #5558e8 0%, #7c4fe3 100%)',
            },
          }}
        >
          Home
        </Button>
        <Button
          variant="outlined"
          startIcon={<ArrowBack />}
          onClick={() => navigate(-1)}
          sx={{
            borderColor: '#8b5cf6',
            color: '#8b5cf6',
            '&:hover': {
              borderColor: '#9f6cf8',
              bgcolor: 'rgba(139, 92, 246, 0.1)',
            },
          }}
        >
          Back
        </Button>
      </Box>
    </Box>
  );
};

export default NotFound;
