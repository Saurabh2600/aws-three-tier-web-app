import { render, screen } from '@testing-library/react';
import App from './App';

test('renders the home page heading', () => {
  render(<App />);
  expect(screen.getByText(/aws 3-tier web app demo/i)).toBeInTheDocument();
});
