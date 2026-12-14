import { useState } from 'react';
import Rating from '@mui/material/Rating';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Stack from '@mui/material/Stack';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Divider from '@mui/material/Divider';

export default function StarRating() {
  const [reviews, setReviews] = useState([]);
  const [writeOpen, setWriteOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);

  const [value, setValue] = useState(0);
  const [comment, setComment] = useState('');

  const handleCloseWrite = () => {
    setWriteOpen(false);
    setValue(0);
    setComment('');
  };

  const handleSubmit = (e) => {
    e.preventDefault();

    const newReview = {
      id: Date.now(),
      rating: value,
      comment: comment.trim(),
      createdAt: new Date().toLocaleString(),
    };

    console.log('Submitted review:', newReview);
    setReviews((prev) => [newReview, ...prev]);
    handleCloseWrite();
  };

  return (
    <>
<Stack
  direction="row"
  spacing={2}
  sx={{
    position: 'sticky',
    top: 24, // Pins 24px from the top of the viewport when scrolling
    ml: 4,
    zIndex: 10, // Keeps buttons above page content while scrolling
  }}
>
  <Button variant="contained" onClick={() => setWriteOpen(true)}>
    Leave a Review
  </Button>
  <Button variant="outlined" onClick={() => setListOpen(true)}>
    View Reviews ({reviews.length})
  </Button>
</Stack>

      {/* Modal 1: Submit a Review */}
      <Dialog open={writeOpen} onClose={handleCloseWrite} fullWidth maxWidth="xs">
        <form onSubmit={handleSubmit}>
          <DialogTitle>Leave us a review!</DialogTitle>

          <DialogContent dividers>
            <Rating
              name="star-rating"
              value={value}
              precision={0.5}
              size="large"
              onChange={(_, newValue) => setValue(newValue ?? 0)}
            />

            <TextField
              fullWidth
              multiline
              rows={3}
              margin="normal"
              label="Write your review..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </DialogContent>

          <DialogActions>
            <Button onClick={handleCloseWrite}>Cancel</Button>
            <Button type="submit" variant="contained">
              Submit Review
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Modal 2: View All Reviews */}
      <Dialog
        open={listOpen}
        onClose={() => setListOpen(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>All Reviews ({reviews.length})</DialogTitle>

        <DialogContent dividers>
          {reviews.length === 0 ? (
            <Typography color="text.secondary">
              No reviews yet. Be the first to leave one!
            </Typography>
          ) : (
            <Stack divider={<Divider />} spacing={2}>
              {reviews.map((review) => (
                <Box key={review.id}>
                  <Stack
                    direction="row"
                    justifyContent="space-between"
                    alignItems="center"
                  >
                    <Rating
                      value={review.rating}
                      precision={0.5}
                      readOnly
                      size="small"
                    />
                    <Typography variant="caption" color="text.secondary">
                      {review.createdAt}
                    </Typography>
                  </Stack>

                  {review.comment && (
                    <Typography variant="body2" sx={{ mt: 0.5 }}>
                      {review.comment}
                    </Typography>
                  )}
                </Box>
              ))}
            </Stack>
          )}
        </DialogContent>

        <DialogActions>
          <Button onClick={() => setListOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
